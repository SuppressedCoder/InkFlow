//! What to send to the person's other devices, and how to take in what they sent.
//!
//! This module only touches the database; `inkflow-sync` does the talking. Three rules
//! make the order of arrival irrelevant: each field keeps its newest value by clock, page
//! content is Yjs updates that merge in any order, and history only grows.

use std::collections::BTreeSet;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use yrs::types::text::YChange;
use yrs::types::xml::{XmlFragment, XmlOut};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map as _, Out, ReadTxn, Text, Transact};

use crate::clock::Clock;
use crate::error::{Error, Result};
use crate::tree::{self, Fields, Table};
use crate::{assets, pages, search, settings};

const ACCOUNT: &str = "sync.account";
const EMAIL: &str = "sync.email";
/// Kept after signing out, so that two people's notes on one computer never mix.
const OWNER: &str = "sync.owner";
pub(crate) const CURSOR: &str = "sync.cursor";
/// The notebook to drop once the first look at the account is complete.
const STARTER: &str = "sync.starter";

const MOST_ITEMS: i64 = 300;
/// Characters in one push. A single larger page still goes, on its own.
const MOST_DATA: usize = 2_000_000;

/// One row, with the clock of each field.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Item {
    pub kind: String,
    pub id: String,
    pub fields: Fields,
    pub clocks: Fields,
}

/// One change to the content of a page.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageUpdate {
    pub id: String,
    pub page_id: String,
    /// A Yjs update in base64.
    pub data: String,
    pub device: String,
}

#[derive(Debug, Default)]
pub struct Outgoing {
    pub items: Vec<Item>,
    pub updates: Vec<PageUpdate>,
    receipt: Vec<Sent>,
}

impl Outgoing {
    pub fn is_empty(&self) -> bool {
        self.items.is_empty() && self.updates.is_empty()
    }
}

/// What to mark as sent. Rows that changed again in the meantime stay unsent.
#[derive(Debug)]
enum Sent {
    Row(Table, String, String),
    Review(String, i64),
    QuizResult(String),
    Time(String, String, String, i64),
    File(String),
    FileText(String, i64),
    Page(String, i64),
}

#[derive(Debug, Deserialize)]
pub struct Incoming {
    pub items: Vec<Item>,
    pub updates: Vec<PageUpdate>,
    pub cursor: i64,
    pub more: bool,
}

/// What the UI should read again.
#[derive(Debug, Default, Clone, Serialize)]
pub struct Changes {
    pub tree: bool,
    pub study: bool,
    pub pages: BTreeSet<String>,
}

impl Changes {
    pub fn is_empty(&self) -> bool {
        !self.tree && !self.study && self.pages.is_empty()
    }

    pub fn add(&mut self, other: Changes) {
        self.tree |= other.tree;
        self.study |= other.study;
        self.pages.extend(other.pages);
    }
}

pub fn account(conn: &Connection) -> Result<Option<(String, String)>> {
    let text = |key| -> Result<Option<String>> {
        Ok(settings::get(conn, key)?.and_then(|v| v.as_str().map(String::from)))
    };
    Ok(text(ACCOUNT)?.zip(text(EMAIL)?))
}

/// Joins this library to an account. Everything in it will be sent.
pub fn link(conn: &mut Connection, device: &str, account: &str, email: &str) -> Result<()> {
    let owner = settings::get(conn, OWNER)?;
    if owner.is_some_and(|owner| owner != json!(account)) {
        return Err(Error::Invalid(
            "The notes on this computer already sync with another account. Sign in with that one."
                .into(),
        ));
    }
    let tx = conn.transaction()?;
    // Changes made while signed out were folded into the page, so each page goes whole.
    tx.execute(
        "INSERT INTO page_update (page_id, \"update\", origin_device, created_at, folded)
         SELECT page_id, ydoc_state, ?1, updated_at, 1 FROM page_doc",
        [device],
    )?;
    settings::set(&tx, OWNER, &json!(account))?;
    settings::set(&tx, ACCOUNT, &json!(account))?;
    settings::set(&tx, EMAIL, &json!(email))?;
    settings::set(&tx, CURSOR, &Value::Null)?;
    tx.commit()?;
    Ok(())
}

/// Stops syncing. The notes stay on this computer.
pub fn unlink(conn: &Connection) -> Result<()> {
    for key in [ACCOUNT, EMAIL, CURSOR, STARTER] {
        settings::set(conn, key, &Value::Null)?;
    }
    Ok(())
}

pub fn cursor(conn: &Connection) -> Result<i64> {
    Ok(settings::get(conn, CURSOR)?
        .and_then(|v| v.as_i64())
        .unwrap_or(0))
}

/// The notebook to drop after this look at the account, if any. Decided before a device's
/// first look, and remembered in case the connection fails partway through it.
pub fn starter(conn: &Connection) -> Result<Option<String>> {
    if cursor(conn)? == 0 {
        settings::set(conn, STARTER, &json!(untouched_starter(conn)?))?;
    }
    Ok(settings::get(conn, STARTER)?.and_then(|v| v.as_str().map(String::from)))
}

/// The empty notebook a new library starts with, if nothing was done with it.
fn untouched_starter(conn: &Connection) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT n.id FROM notebook n
             WHERE n.name = 'My notebook' AND n.deleted_at IS NULL
               AND (SELECT count(*) FROM section) = 1 AND (SELECT count(*) FROM page) = 1
               AND (SELECT count(*) FROM notebook) = 1
               AND (SELECT count(*) FROM page WHERE title <> '') = 0
               AND NOT EXISTS (SELECT 1 FROM page_update) AND NOT EXISTS (SELECT 1 FROM page_doc)
               AND NOT EXISTS (SELECT 1 FROM card) AND NOT EXISTS (SELECT 1 FROM quiz)",
            [],
            |r| r.get(0),
        )
        .optional()?)
}

/// Removes that notebook when the account brought real ones. It was never sent.
pub fn drop_starter(conn: &mut Connection, id: &str) -> Result<bool> {
    let tx = conn.transaction()?;
    let others: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM notebook WHERE id <> ?1 AND deleted_at IS NULL)",
        [id],
        |r| r.get(0),
    )?;
    let used: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM page p JOIN section s ON s.id = p.section_id
           WHERE s.notebook_id = ?1 AND (p.title <> ''
             OR EXISTS (SELECT 1 FROM page_update u WHERE u.page_id = p.id)))",
        [id],
        |r| r.get(0),
    )?;
    settings::set(&tx, STARTER, &Value::Null)?;
    if !others || used {
        tx.commit()?;
        return Ok(false);
    }
    tx.execute(
        "DELETE FROM page WHERE section_id IN (SELECT id FROM section WHERE notebook_id = ?1)",
        [id],
    )?;
    tx.execute("DELETE FROM section WHERE notebook_id = ?1", [id])?;
    tx.execute("DELETE FROM notebook WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(true)
}

/// The next things to send, oldest first. Empty once everything is sent.
pub fn outgoing(conn: &mut Connection, device: &str) -> Result<Outgoing> {
    let mut out = Outgoing::default();
    let mut size = 0;
    for table in Table::ALL {
        rows_to_send(conn, table, &mut out)?;
    }
    history_to_send(conn, &mut out)?;
    files_to_send(conn, &mut out)?;
    // Everything above is small except the text of files, which is sent one at a time.
    for item in &out.items {
        size += item
            .fields
            .get("pages")
            .map_or(200, |p| p.to_string().len());
    }

    let waiting = conn
        .prepare_cached(
            "SELECT page_id, max(id) FROM page_update WHERE synced = 0 GROUP BY page_id ORDER BY 2",
        )?
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (page_id, last) in waiting {
        if size > MOST_DATA {
            break;
        }
        let changes = conn
            .prepare_cached(
                "SELECT \"update\" FROM page_update WHERE page_id = ?1 AND synced = 0 AND id <= ?2
                 ORDER BY id",
            )?
            .query_map(params![page_id, last], |r| r.get::<_, Vec<u8>>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let merged = yrs::merge_updates_v1(&changes)
            .map_err(|e| Error::Corrupt(format!("page {page_id}: {e}")))?;
        let update = prepare(conn, &page_id, device, &merged)?;
        size += update.data.len();
        out.updates.push(update);
        out.receipt.push(Sent::Page(page_id, last));
    }
    Ok(out)
}

/// Wraps page content for sending and remembers its id, so it is skipped on return.
fn prepare(conn: &Connection, page_id: &str, device: &str, data: &[u8]) -> Result<PageUpdate> {
    let id = uuid::Uuid::now_v7().to_string();
    conn.execute("INSERT INTO sync_sent (id) VALUES (?1)", [&id])?;
    Ok(PageUpdate {
        id,
        page_id: page_id.into(),
        data: B64.encode(data),
        device: device.into(),
    })
}

/// A page as one change, to replace the many that are stored online. `None` if this
/// device doesn't have the page.
pub fn whole_page(conn: &Connection, device: &str, page_id: &str) -> Result<Option<PageUpdate>> {
    let updates = pages::raw_updates(conn, page_id)?;
    if updates.is_empty() {
        return Ok(None);
    }
    let merged = yrs::merge_updates_v1(&updates)
        .map_err(|e| Error::Corrupt(format!("page {page_id}: {e}")))?;
    prepare(conn, page_id, device, &merged).map(Some)
}

fn rows_to_send(conn: &Connection, table: Table, out: &mut Outgoing) -> Result<()> {
    let room = MOST_ITEMS - out.items.len() as i64;
    let sql = format!(
        "SELECT id, clocks, created_at, {} FROM {} WHERE dirty = 1 ORDER BY id LIMIT ?1",
        table.fields().join(", "),
        table.name()
    );
    let mut stmt = conn.prepare_cached(&sql)?;
    let mut rows = stmt.query([room.max(0)])?;
    while let Some(r) = rows.next()? {
        let (id, stamps): (String, String) = (r.get(0)?, r.get(1)?);
        let mut clocks: Fields = serde_json::from_str(&stamps)?;
        let mut fields = Fields::new();
        for (i, name) in table.fields().iter().enumerate() {
            // A field nobody has written still has its default everywhere.
            if clocks.contains_key(*name) {
                fields.insert((*name).into(), tree::to_json(r.get_ref(i + 3)?));
            }
        }
        fields.insert("created_at".into(), tree::to_json(r.get_ref(2)?));
        clocks.insert("created_at".into(), json!("0"));
        out.receipt.push(Sent::Row(table, id.clone(), stamps));
        out.items.push(Item {
            kind: table.name().into(),
            id,
            fields,
            clocks,
        });
    }
    Ok(())
}

/// An item whose fields never change, apart from those with a clock of their own.
fn fixed(kind: &str, id: String, fields: Value, moving: &[(&str, String)]) -> Item {
    let fields = fields.as_object().cloned().unwrap_or_default();
    let mut clocks: Fields = fields.keys().map(|k| (k.clone(), json!("0"))).collect();
    for (key, clock) in moving {
        clocks.insert((*key).into(), json!(clock));
    }
    Item {
        kind: kind.into(),
        id,
        fields,
        clocks,
    }
}

/// A number as a clock: written so that larger numbers sort later.
fn counter(n: i64) -> String {
    format!("{n:015}")
}

fn history_to_send(conn: &Connection, out: &mut Outgoing) -> Result<()> {
    let mut add = |item, sent| {
        out.items.push(item);
        out.receipt.push(sent);
    };
    let mut stmt = conn.prepare_cached(
        "SELECT id, card_id, rating, state, reviewed_at, elapsed_ms, before, undone
         FROM review_log WHERE synced = 0 ORDER BY id LIMIT ?1",
    )?;
    let mut rows = stmt.query([MOST_ITEMS])?;
    while let Some(r) = rows.next()? {
        let id: String = r.get(0)?;
        let undone: i64 = r.get(7)?;
        let fields = json!({
            "card_id": r.get::<_, String>(1)?,
            "rating": r.get::<_, i64>(2)?,
            "state": r.get::<_, i64>(3)?,
            "reviewed_at": r.get::<_, i64>(4)?,
            "elapsed_ms": r.get::<_, i64>(5)?,
            "before": r.get::<_, String>(6)?,
            "undone": undone,
        });
        let item = fixed(
            "review_log",
            id.clone(),
            fields,
            &[("undone", counter(undone))],
        );
        add(item, Sent::Review(id, undone));
    }

    let mut stmt = conn.prepare_cached(
        "SELECT id, quiz_id, answers, correct, total, taken_at
         FROM quiz_result WHERE synced = 0 ORDER BY id LIMIT ?1",
    )?;
    let mut rows = stmt.query([MOST_ITEMS])?;
    while let Some(r) = rows.next()? {
        let id: String = r.get(0)?;
        let fields = json!({
            "quiz_id": r.get::<_, String>(1)?,
            "answers": r.get::<_, String>(2)?,
            "correct": r.get::<_, i64>(3)?,
            "total": r.get::<_, i64>(4)?,
            "taken_at": r.get::<_, i64>(5)?,
        });
        add(
            fixed("quiz_result", id.clone(), fields, &[]),
            Sent::QuizResult(id),
        );
    }

    let mut stmt = conn.prepare_cached(
        "SELECT day, page_id, device, ms FROM study_time WHERE synced = 0 LIMIT ?1",
    )?;
    let mut rows = stmt.query([MOST_ITEMS])?;
    while let Some(r) = rows.next()? {
        let (day, page, device): (String, String, String) = (r.get(0)?, r.get(1)?, r.get(2)?);
        let ms: i64 = r.get(3)?;
        let id = format!("{day} {page} {device}");
        let item = fixed(
            "study_time",
            id,
            json!({ "ms": ms }),
            &[("ms", counter(ms))],
        );
        add(item, Sent::Time(day, page, device, ms));
    }
    Ok(())
}

/// Files that are stored online by now, so other devices may hear of them.
fn files_to_send(conn: &Connection, out: &mut Outgoing) -> Result<()> {
    let mut stmt = conn.prepare_cached(
        "SELECT hash, mime, name, bytes, created_at FROM asset
         WHERE remote_status = 'uploaded' LIMIT ?1",
    )?;
    let mut rows = stmt.query([MOST_ITEMS])?;
    while let Some(r) = rows.next()? {
        let hash: String = r.get(0)?;
        let fields = json!({
            "mime": r.get::<_, String>(1)?,
            "name": r.get::<_, String>(2)?,
            "bytes": r.get::<_, i64>(3)?,
            "created_at": r.get::<_, i64>(4)?,
        });
        out.items.push(fixed("asset", hash.clone(), fields, &[]));
        out.receipt.push(Sent::File(hash));
    }

    let next: Option<String> = conn
        .query_row(
            "SELECT hash FROM asset WHERE text_synced = 0
               AND EXISTS (SELECT 1 FROM asset_text t WHERE t.hash = asset.hash) LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(hash) = next {
        let text = assets::text(conn, &hash)?;
        let count = text.len() as i64;
        let fields = json!({ "pages": text });
        let item = fixed(
            "asset_text",
            hash.clone(),
            fields,
            &[("pages", counter(count))],
        );
        out.items.push(item);
        out.receipt.push(Sent::FileText(hash, count));
    }
    Ok(())
}

pub fn sent(conn: &mut Connection, batch: Outgoing) -> Result<()> {
    let tx = conn.transaction()?;
    for sent in batch.receipt {
        match sent {
            Sent::Row(table, id, clocks) => tx.execute(
                &format!(
                    "UPDATE {} SET dirty = 0 WHERE id = ?1 AND clocks = ?2",
                    table.name()
                ),
                params![id, clocks],
            ),
            Sent::Review(id, undone) => tx.execute(
                "UPDATE review_log SET synced = 1 WHERE id = ?1 AND undone = ?2",
                params![id, undone],
            ),
            Sent::QuizResult(id) => {
                tx.execute("UPDATE quiz_result SET synced = 1 WHERE id = ?1", [id])
            }
            Sent::Time(day, page, device, ms) => tx.execute(
                "UPDATE study_time SET synced = 1
                 WHERE day = ?1 AND page_id = ?2 AND device = ?3 AND ms = ?4",
                params![day, page, device, ms],
            ),
            Sent::File(hash) => tx.execute(
                "UPDATE asset SET remote_status = 'synced' WHERE hash = ?1",
                [hash],
            ),
            Sent::FileText(hash, count) => tx.execute(
                "UPDATE asset SET text_synced = 1 WHERE hash = ?1
                   AND (SELECT count(*) FROM asset_text t WHERE t.hash = ?1) = ?2",
                params![hash, count],
            ),
            Sent::Page(page_id, last) => {
                tx.execute(
                    "UPDATE page_update SET synced = 1 WHERE page_id = ?1 AND id <= ?2",
                    params![page_id, last],
                )?;
                tx.execute(
                    "DELETE FROM page_update WHERE page_id = ?1 AND synced = 1 AND folded = 1",
                    [page_id],
                )
            }
        }?;
    }
    tx.commit()?;
    Ok(())
}

/// Files that aren't stored online yet, smallest first so that most are safe soon.
pub fn files_to_upload(conn: &Connection) -> Result<Vec<String>> {
    let hashes = conn
        .prepare_cached("SELECT hash FROM asset WHERE remote_status = 'local' ORDER BY bytes")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(hashes)
}

pub fn file_uploaded(conn: &Connection, hash: &str) -> Result<()> {
    conn.execute(
        "UPDATE asset SET remote_status = 'uploaded' WHERE hash = ?1 AND remote_status = 'local'",
        [hash],
    )?;
    Ok(())
}

/// Takes in changes from other devices. The cursor moves in the same transaction, so a
/// crash can neither skip a change nor lose one.
pub fn incoming(conn: &mut Connection, clock: &Clock, batch: Incoming) -> Result<Changes> {
    let mut changes = Changes::default();
    let mut moved = Vec::new();
    let mut reindex = BTreeSet::new();
    let mut tx = conn.transaction()?;
    for item in batch.items {
        // One damaged row must not stop everything behind it.
        let point = tx.savepoint()?;
        match take_item(&point, clock, &item, &mut changes, &mut reindex) {
            Ok(table) => {
                point.commit()?;
                moved.extend(table.map(|table| (table, item.id)));
            }
            Err(e) => eprintln!("Skipped {} {} from sync: {e}", item.kind, item.id),
        }
    }
    for update in batch.updates {
        let ours = tx.execute("DELETE FROM sync_sent WHERE id = ?1", [&update.id])? > 0;
        if ours {
            continue;
        }
        let bytes = B64.decode(&update.data).ok();
        let Some(bytes) = bytes.filter(|b| yrs::Update::decode_v1(b).is_ok()) else {
            eprintln!("Skipped a damaged change to page {}", update.page_id);
            continue;
        };
        tx.execute(
            "INSERT INTO page_update (page_id, \"update\", origin_device, created_at, synced)
             VALUES (?1, ?2, ?3, ?4, 1)",
            params![update.page_id, bytes, update.device, crate::clock::now_ms()],
        )?;
        changes.pages.insert(update.page_id);
    }
    reindex.extend(changes.pages.iter().cloned());
    for page_id in &reindex {
        index_page(&tx, page_id)?;
    }
    for (table, id) in moved {
        break_cycle(&tx, clock, table, &id)?;
    }
    settings::set(&tx, CURSOR, &json!(batch.cursor))?;
    tx.commit()?;
    Ok(changes)
}

/// Stores the newer fields of one row. Gives the table if the row may have moved.
fn take_item(
    conn: &rusqlite::Savepoint<'_>,
    clock: &Clock,
    item: &Item,
    changes: &mut Changes,
    reindex: &mut BTreeSet<String>,
) -> Result<Option<Table>> {
    let Item {
        kind,
        id,
        fields,
        clocks,
    } = item;
    let text = |key: &str| fields.get(key).and_then(Value::as_str).unwrap_or_default();
    let number = |key: &str| fields.get(key).and_then(Value::as_i64).unwrap_or(0);
    match kind.as_str() {
        "review_log" => {
            conn.execute(
                "INSERT INTO review_log
                   (id, card_id, rating, state, reviewed_at, elapsed_ms, before, undone, synced)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
                 ON CONFLICT DO UPDATE SET undone = max(undone, excluded.undone)",
                params![
                    id,
                    text("card_id"),
                    number("rating"),
                    number("state"),
                    number("reviewed_at"),
                    number("elapsed_ms"),
                    text("before"),
                    number("undone")
                ],
            )?;
            changes.study = true;
        }
        "quiz_result" => {
            conn.execute(
                "INSERT OR IGNORE INTO quiz_result
                   (id, quiz_id, answers, correct, total, taken_at, synced)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
                params![
                    id,
                    text("quiz_id"),
                    text("answers"),
                    number("correct"),
                    number("total"),
                    number("taken_at")
                ],
            )?;
            changes.study = true;
        }
        "study_time" => {
            let mut parts = id.splitn(3, ' ');
            let (Some(day), Some(page), Some(device)) = (parts.next(), parts.next(), parts.next())
            else {
                return Err(Error::Corrupt("a study time without a page".into()));
            };
            conn.execute(
                "INSERT INTO study_time (day, page_id, device, ms, synced) VALUES (?1, ?2, ?3, ?4, 1)
                 ON CONFLICT DO UPDATE SET ms = max(ms, excluded.ms)",
                params![day, page, device, number("ms")],
            )?;
            changes.study = true;
        }
        "asset" => {
            // The id becomes a path on this computer, and the window trusts the type.
            if !assets::is_hash(id) || !assets::MIME_TYPES.contains(&text("mime")) {
                return Err(Error::Corrupt("a file InkFlow can't use".into()));
            }
            conn.execute(
                "INSERT INTO asset (hash, mime, name, bytes, created_at, remote_status, text_synced)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'synced', 1)
                 ON CONFLICT DO UPDATE SET remote_status = 'synced'",
                params![
                    id,
                    text("mime"),
                    text("name"),
                    number("bytes"),
                    number("created_at")
                ],
            )?;
        }
        "asset_text" => {
            let pages = fields.get("pages").cloned().unwrap_or_default();
            let pages: Vec<(u32, String)> = serde_json::from_value(pages)?;
            for (index, text) in pages {
                conn.prepare_cached(
                    "INSERT OR IGNORE INTO asset_text (hash, page_index, text) VALUES (?1, ?2, ?3)",
                )?
                .execute(params![id, index, text])?;
            }
            let waiting = conn
                .prepare("DELETE FROM sync_wants_text WHERE hash = ?1 RETURNING page_id")?
                .query_map([id], |r| r.get(0))?
                .collect::<rusqlite::Result<Vec<String>>>()?;
            reindex.extend(waiting);
        }
        _ => {
            // A kind from a newer version is read again after this device updates.
            let Some(table) = Table::ALL.into_iter().find(|t| t.name() == kind) else {
                return Ok(None);
            };
            return take_row(conn, clock, table, id, fields, clocks, changes)
                .map(|moved| moved.then_some(table));
        }
    }
    Ok(None)
}

fn take_row(
    conn: &rusqlite::Savepoint<'_>,
    clock: &Clock,
    table: Table,
    id: &str,
    fields: &Fields,
    clocks: &Fields,
    changes: &mut Changes,
) -> Result<bool> {
    let stored: Option<(String, bool)> = conn
        .query_row(
            &format!("SELECT clocks, dirty FROM {} WHERE id = ?1", table.name()),
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (ours, dirty): (Fields, bool) = match &stored {
        Some((clocks, dirty)) => (serde_json::from_str(clocks)?, *dirty),
        None => (Map::new(), false),
    };
    let stamp = |from: &Fields, key: &str| -> String {
        let stamp = from.get(key).and_then(Value::as_str);
        stamp.unwrap_or_default().to_string()
    };
    let mut newer = Fields::new();
    for key in table.fields() {
        let theirs = stamp(clocks, key);
        clock.observe(&theirs);
        if let Some(value) = fields.get(*key).filter(|_| theirs > stamp(&ours, key)) {
            newer.insert((*key).into(), value.clone());
        }
    }
    if newer.is_empty() {
        return Ok(false);
    }
    if stored.is_none() {
        tree::insert_stub(conn, table, id)?;
        if let Some(created) = fields.get("created_at").and_then(Value::as_i64) {
            conn.execute(
                &format!("UPDATE {} SET created_at = ?2 WHERE id = ?1", table.name()),
                params![id, created],
            )?;
        }
    }
    tree::write_fields(conn, table, id, &newer, |key| stamp(clocks, key))?;
    conn.execute(
        &format!("UPDATE {} SET dirty = ?2 WHERE id = ?1", table.name()),
        params![id, dirty],
    )?;
    match table {
        Table::Card | Table::Quiz => changes.study = true,
        _ => changes.tree = true,
    }
    Ok(newer.contains_key("parent_page_id") || newer.contains_key("parent_group_id"))
}

/// Two devices can move two pages into each other at the same time. Every device then
/// sees the loop and moves the page back to the top level.
fn break_cycle(conn: &Connection, clock: &Clock, table: Table, id: &str) -> Result<()> {
    let column = match table {
        Table::Page => "parent_page_id",
        _ => "parent_group_id",
    };
    let parent: Option<String> = conn
        .query_row(
            &format!("SELECT {column} FROM {} WHERE id = ?1", table.name()),
            [id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    let move_there = Fields::from_iter([(column.to_string(), json!(parent))]);
    if tree::check_no_cycle(conn, table, id, &move_there).is_ok() {
        return Ok(());
    }
    let to_top = Fields::from_iter([(column.to_string(), Value::Null)]);
    let stamp = clock.tick();
    tree::write_fields(conn, table, id, &to_top, |_| stamp.clone())
}

/// Brings search up to date with a page that changed elsewhere. On the device that made
/// the change, the UI does this.
fn index_page(conn: &Connection, page_id: &str) -> Result<()> {
    let doc = Doc::new();
    let objects = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut();
    for bytes in pages::raw_updates(conn, page_id)? {
        let damaged = |e: String| Error::Corrupt(format!("page {page_id}: {e}"));
        let update = yrs::Update::decode_v1(&bytes).map_err(|e| damaged(e.to_string()))?;
        txn.apply_update(update)
            .map_err(|e| damaged(e.to_string()))?;
    }
    let mut old: BTreeSet<String> = conn
        .prepare_cached("SELECT object_id FROM search_doc WHERE page_id = ?1 AND kind <> 'title'")?
        .query_map([page_id], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    for (id, value) in objects.iter(&txn) {
        match value {
            Out::YMap(object) => {
                let Some(Out::YXmlFragment(body)) = object.get(&txn, "body") else {
                    continue;
                };
                old.remove(id);
                search::put(conn, page_id, id, "text", &plain_text(&txn, &body))?;
            }
            Out::Any(Any::Map(object)) => {
                let is = |key: &str| match object.get(key) {
                    Some(Any::String(s)) => s.to_string(),
                    _ => String::new(),
                };
                if is("t") != "pdf" {
                    continue;
                }
                old.remove(id);
                let hash = is("asset");
                let page = match object.get("page") {
                    Some(Any::Number(n)) => n.as_f64().unwrap_or(0.0) as i64,
                    _ => 0,
                };
                let text: Option<String> = conn
                    .query_row(
                        "SELECT text FROM asset_text WHERE hash = ?1 AND page_index = ?2",
                        params![hash, page],
                        |r| r.get(0),
                    )
                    .optional()?;
                match text {
                    Some(text) => search::put(conn, page_id, id, "pdf", &text)?,
                    None => {
                        conn.execute(
                            "INSERT OR IGNORE INTO sync_wants_text (page_id, hash) VALUES (?1, ?2)",
                            params![page_id, hash],
                        )?;
                    }
                }
            }
            _ => {}
        }
    }
    for id in old {
        search::remove(conn, page_id, &id)?;
    }
    Ok(())
}

/// The same as `plainText` in `src/lib/canvas/page-doc.ts`: one line per block.
fn plain_text<T: ReadTxn, F: XmlFragment>(txn: &T, node: &F) -> String {
    let mut lines = Vec::new();
    let mut line = String::new();
    for child in node.children(txn) {
        match child {
            XmlOut::Text(text) => {
                for part in text.diff(txn, YChange::identity) {
                    if let Out::Any(Any::String(s)) = part.insert {
                        line.push_str(&s);
                    }
                }
            }
            XmlOut::Element(element) if &**element.tag() == "hardBreak" => line.push('\n'),
            XmlOut::Element(element) => {
                if !line.is_empty() {
                    lines.push(std::mem::take(&mut line));
                }
                lines.push(plain_text(txn, &element));
            }
            XmlOut::Fragment(_) => {}
        }
    }
    if !line.is_empty() {
        lines.push(line);
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Core;

    #[test]
    fn a_file_from_elsewhere_cannot_name_a_path_or_an_unsafe_type() {
        let folder = tempfile::tempdir().unwrap();
        let core = Core::open(folder.path()).unwrap();
        let good = "a".repeat(64);
        let file = |id: &str, mime: &str| fixed("asset", id.into(), json!({ "mime": mime }), &[]);
        let batch = Incoming {
            items: vec![
                file("../../../etc/passwd", "image/png"),
                file("a", "image/png"),
                file(&"b".repeat(64), "text/html"),
                file(&good, "image/png"),
            ],
            updates: vec![],
            cursor: 4,
            more: false,
        };
        core.with_clock(|conn, clock| incoming(conn, clock, batch))
            .unwrap();
        let conn = core.conn();
        let mut stmt = conn.prepare("SELECT hash FROM asset").unwrap();
        let hashes = stmt.query_map([], |r| r.get(0)).unwrap();
        let hashes: Vec<String> = hashes.map(|hash| hash.unwrap()).collect();
        assert_eq!(hashes, [good]);
    }
}
