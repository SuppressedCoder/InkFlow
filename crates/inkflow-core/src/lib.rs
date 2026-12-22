//! Everything InkFlow does that isn't drawing on screen. The desktop app and the
//! development bridge both call [`Core::handle`], so they behave the same.

pub mod assets;
pub mod backup;
pub mod cards;
pub mod chats;
pub mod clock;
pub mod compose;
pub mod context;
pub mod error;
pub mod exam;
pub mod latex;
pub mod pages;
pub mod prompt;
pub mod search;
pub mod settings;
pub mod study;
pub mod sync;
pub mod tree;

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::{Connection, TransactionBehavior};
use serde::Deserialize;
use serde_json::{json, Value};

pub use error::{Error, Result};

use clock::Clock;
use pages::IndexChanges;
use tree::{Fields, Table};

const MIGRATIONS: [&str; 6] = [
    include_str!("schema.sql"),
    include_str!("schema_2_chat.sql"),
    include_str!("schema_3_cards.sql"),
    include_str!("schema_4_study.sql"),
    include_str!("schema_5_sync.sql"),
    include_str!("schema_6_groups.sql"),
];

/// Where one secret, such as an API key, is kept. The desktop app uses the system's own
/// credential store.
pub trait KeyStore: Send + Sync {
    fn load(&self) -> std::result::Result<Option<String>, String>;
    fn save(&self, key: Option<&str>) -> std::result::Result<(), String>;
}

pub struct Core {
    root: PathBuf,
    conn: Mutex<Connection>,
    clock: Clock,
}

/// One call from the UI. `src/lib/ipc.ts` has the matching TypeScript types.
#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", content = "args", rename_all = "snake_case")]
pub enum Request {
    TreeLoad {},
    TreeTrash {},
    NodeCreate {
        table: Table,
        fields: Fields,
    },
    NodePatch {
        table: Table,
        id: String,
        fields: Fields,
    },
    PageLoad {
        id: String,
    },
    PageAppend {
        id: String,
        update: String,
        #[serde(default)]
        index: IndexChanges,
    },
    PageIndex {
        id: String,
        index: IndexChanges,
    },
    PageClose {
        id: String,
    },
    PageRecent {
        limit: u32,
    },
    Search {
        query: String,
        limit: u32,
    },
    /// The newest chat of a page, or a fresh one.
    ChatLoad {
        page_id: String,
        #[serde(default)]
        fresh: bool,
    },
    CardList {
        page_id: String,
    },
    /// Cards to study before a moment, everywhere or in one notebook or page.
    CardDue {
        until: i64,
        notebook_id: Option<String>,
        page_id: Option<String>,
    },
    CardDueCount {
        until: i64,
    },
    CardReview {
        id: String,
        rating: u8,
        elapsed_ms: i64,
    },
    CardUnreview {
        id: String,
    },
    QuizList {
        page_id: Option<String>,
    },
    QuizFinish {
        id: String,
        answers: Vec<bool>,
    },
    /// Adds to the time spent on a page on a day such as `2026-01-31`.
    StudyTime {
        page_id: String,
        day: String,
        ms: i64,
    },
    StudyStats {
        past: Vec<i64>,
        ahead: Vec<i64>,
        since_day: String,
    },
    AiCost {
        since: i64,
    },
    AssetGet {
        hash: String,
    },
    AssetSetText {
        hash: String,
        pages: Vec<(u32, String)>,
    },
    AssetText {
        hash: String,
    },
    /// A number that changes when another program, such as the connector to the Claude
    /// app, has written to the library.
    OutsideChanges {},
    SettingsLoad {},
    SettingSet {
        key: String,
        value: Value,
    },
}

impl Request {
    /// Whether this leaves something to send to other devices. Time spent on a page isn't
    /// worth a round of its own.
    pub fn is_change(&self) -> bool {
        matches!(
            self,
            Request::NodeCreate { .. }
                | Request::NodePatch { .. }
                | Request::PageAppend { .. }
                | Request::CardReview { .. }
                | Request::CardUnreview { .. }
                | Request::QuizFinish { .. }
                | Request::AssetSetText { .. }
        )
    }
}

impl Core {
    /// Opens the library in `root`, creating or upgrading it as needed.
    pub fn open(root: impl Into<PathBuf>) -> Result<Self> {
        let root = root.into();
        std::fs::create_dir_all(root.join("assets"))?;
        let conn = Connection::open(root.join("inkflow.db"))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        Self::with_connection(conn, root)
    }

    /// A library that is gone when the program ends, for the preview in a browser. It has
    /// no folder to keep files in.
    /// `saved` is what [`Core::bytes`] gave earlier.
    pub fn in_memory(saved: Option<&[u8]>) -> Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        if let Some(saved) = saved {
            conn.deserialize_read_exact("main", saved, saved.len(), false)?;
        }
        Self::with_connection(conn, PathBuf::new())
    }

    /// The whole library except its files.
    pub fn bytes(&self) -> Result<Vec<u8>> {
        Ok(self.conn().serialize("main")?.to_vec())
    }

    fn with_connection(mut conn: Connection, root: PathBuf) -> Result<Self> {
        migrate(&mut conn)?;
        let device = device_id(&conn)?;
        let clock = Clock::new(device);
        observe_stored_clocks(&conn, &clock)?;
        Ok(Self {
            root,
            conn: Mutex::new(conn),
            clock,
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn conn(&self) -> MutexGuard<'_, Connection> {
        // A panic while holding the lock rolls its transaction back, so the
        // connection itself is still good.
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The database together with the clock, for sync.
    pub fn with_clock<T>(&self, work: impl FnOnce(&mut Connection, &Clock) -> T) -> T {
        work(&mut self.conn(), &self.clock)
    }

    pub fn asset_folder(&self) -> PathBuf {
        self.root.join("assets")
    }

    pub fn import_asset(&self, name: &str, mime: &str, data: &[u8]) -> Result<assets::Asset> {
        assets::import(&self.conn(), &self.root.join("assets"), name, mime, data)
    }

    /// Adds a page of typed text at the end of a section and returns its id.
    pub fn write_page(&self, section_id: &str, title: &str, markdown: &str) -> Result<String> {
        let mut conn = self.conn();
        let exists: bool = conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM section s JOIN notebook n ON n.id = s.notebook_id
             LEFT JOIN section_group g ON g.id = s.group_id
             WHERE s.id = ?1 AND s.deleted_at IS NULL AND n.deleted_at IS NULL
               AND g.deleted_at IS NULL)",
            [section_id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(Error::NotFound);
        }
        let fields = json!({
            "section_id": section_id,
            "title": title,
            "sort_key": compose::last_key(&conn, section_id)?,
        });
        let fields = fields.as_object().cloned().unwrap_or_default();
        let page = tree::create(&mut conn, &self.clock, Table::Page, fields)?;
        let id = page["id"].as_str().unwrap_or_default().to_string();
        let (update, index) = compose::text_box(markdown);
        pages::append(&mut conn, self.clock.device(), &id, &update, index)?;
        Ok(id)
    }

    pub fn locate_asset(&self, hash: &str) -> Result<(assets::Asset, PathBuf)> {
        assets::locate(&self.conn(), &self.root.join("assets"), hash)
    }

    pub fn handle(&self, request: Request) -> Result<Value> {
        let mut conn = self.conn();
        Ok(match request {
            Request::TreeLoad {} => tree::load(&conn)?,
            Request::TreeTrash {} => json!(tree::trash(&conn)?),
            Request::NodeCreate { table, fields } => {
                tree::create(&mut conn, &self.clock, table, fields)?
            }
            Request::NodePatch { table, id, fields } => {
                tree::patch(&mut conn, &self.clock, table, &id, fields)?
            }
            Request::PageLoad { id } => json!(pages::load(&conn, &id)?),
            Request::PageAppend { id, update, index } => {
                pages::append(&mut conn, self.clock.device(), &id, &update, index)?;
                Value::Null
            }
            Request::PageIndex { id, index } => {
                pages::reindex(&mut conn, &id, index)?;
                Value::Null
            }
            Request::PageClose { id } => {
                pages::compact(&mut conn, &id)?;
                Value::Null
            }
            Request::PageRecent { limit } => json!(pages::recent(&conn, limit)?),
            Request::Search { query, limit } => json!(search::query(&conn, &query, limit)?),
            Request::ChatLoad { page_id, fresh } => json!(if fresh {
                chats::create(&conn, &page_id)?
            } else {
                chats::latest(&conn, &page_id)?
            }),
            Request::CardList { page_id } => json!(cards::of_page(&conn, &page_id)?),
            Request::CardDue {
                until,
                notebook_id,
                page_id,
            } => json!(cards::due(
                &conn,
                until,
                notebook_id.as_deref(),
                page_id.as_deref()
            )?),
            Request::CardDueCount { until } => json!(cards::count_due(&conn, until)?),
            Request::CardReview {
                id,
                rating,
                elapsed_ms,
            } => json!(cards::review(
                &mut conn,
                &self.clock,
                &id,
                rating,
                elapsed_ms
            )?),
            Request::CardUnreview { id } => json!(cards::unreview(&mut conn, &self.clock, &id)?),
            Request::QuizList { page_id } => json!(study::quizzes(&conn, page_id.as_deref())?),
            Request::QuizFinish { id, answers } => {
                study::finish_quiz(&conn, &id, &answers)?;
                Value::Null
            }
            Request::StudyTime { page_id, day, ms } => {
                study::add_time(&conn, self.clock.device(), &page_id, &day, ms)?;
                Value::Null
            }
            Request::StudyStats {
                past,
                ahead,
                since_day,
            } => json!(study::stats(&conn, &past, &ahead, &since_day)?),
            Request::AiCost { since } => json!(chats::cost_since(&conn, since)?),
            Request::AssetGet { hash } => json!(assets::get(&conn, &hash)?),
            Request::AssetSetText { hash, pages } => {
                assets::set_text(&mut conn, &hash, &pages)?;
                Value::Null
            }
            Request::AssetText { hash } => json!(assets::text(&conn, &hash)?),
            Request::OutsideChanges {} => {
                json!(conn.pragma_query_value(None, "data_version", |r| r.get::<_, i64>(0))?)
            }
            Request::SettingsLoad {} => Value::Object(settings::all(&conn)?),
            Request::SettingSet { key, value } => {
                settings::set(&conn, &key, &value)?;
                Value::Null
            }
        })
    }
}

fn migrate(conn: &mut Connection) -> Result<()> {
    let version: usize =
        conn.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))? as usize;
    if version > MIGRATIONS.len() {
        return Err(Error::Invalid(
            "This library was made by a newer version of InkFlow. Update InkFlow to open it."
                .into(),
        ));
    }
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(version) {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        // The app and its connector can both open the library just after an update.
        let done: i64 = tx.pragma_query_value(None, "user_version", |r| r.get(0))?;
        if done > i as i64 {
            continue;
        }
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (i + 1) as i64)?;
        // Other devices may have sent kinds of notes that this version didn't know yet.
        if i > 0 {
            tx.execute("DELETE FROM setting WHERE key = ?1", [sync::CURSOR])?;
        }
        tx.commit()?;
    }
    Ok(())
}

fn device_id(conn: &Connection) -> Result<String> {
    if let Some(Value::String(id)) = settings::get(conn, "device.id")? {
        return Ok(id);
    }
    let id = uuid::Uuid::now_v7().simple().to_string();
    settings::set(conn, "device.id", &json!(id))?;
    Ok(id)
}

/// Starts the clock after everything already stored, even if the system clock was
/// set back since the last run.
fn observe_stored_clocks(conn: &Connection, clock: &Clock) -> Result<()> {
    for table in Table::ALL {
        let latest: Option<String> = conn.query_row(
            &format!(
                "SELECT max(j.value) FROM {} t, json_each(t.clocks) j",
                table.name()
            ),
            [],
            |r| r.get(0),
        )?;
        if let Some(stamp) = latest {
            clock.observe(&stamp);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
