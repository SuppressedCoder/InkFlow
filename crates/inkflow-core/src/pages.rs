//! Page content. The UI edits a Yjs document and sends each change as an update; the
//! updates are appended to a log and folded into one stored state now and then.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use yrs::updates::decoder::Decode;
use yrs::Update;

use crate::clock::now_ms;
use crate::error::{Error, Result};
use crate::search;

const COMPACT_AFTER: i64 = 200;

#[derive(Debug, Serialize)]
pub struct PageContent {
    /// Base64 Yjs updates, oldest first. Applying all of them rebuilds the page.
    pub updates: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct IndexChanges {
    #[serde(default)]
    pub put: Vec<IndexEntry>,
    #[serde(default)]
    pub remove: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct IndexEntry {
    pub object_id: String,
    pub kind: String,
    pub text: String,
}

pub fn load(conn: &Connection, page_id: &str) -> Result<PageContent> {
    ensure_page(conn, page_id)?;
    conn.execute(
        "INSERT INTO page_visit (page_id, visited_at) VALUES (?1, ?2)
         ON CONFLICT (page_id) DO UPDATE SET visited_at = ?2",
        params![page_id, now_ms()],
    )?;
    Ok(PageContent {
        updates: raw_updates(conn, page_id)?
            .into_iter()
            .map(|u| B64.encode(u))
            .collect(),
    })
}

pub fn raw_updates(conn: &Connection, page_id: &str) -> Result<Vec<Vec<u8>>> {
    let mut out = Vec::new();
    let state: Option<Vec<u8>> = conn
        .query_row(
            "SELECT ydoc_state FROM page_doc WHERE page_id = ?1",
            [page_id],
            |r| r.get(0),
        )
        .optional()?;
    out.extend(state);
    let mut stmt = conn.prepare_cached(
        "SELECT \"update\" FROM page_update WHERE page_id = ?1 AND folded = 0 ORDER BY id",
    )?;
    for update in stmt.query_map([page_id], |r| r.get(0))? {
        out.push(update?);
    }
    Ok(out)
}

pub fn append(
    conn: &mut Connection,
    device: &str,
    page_id: &str,
    update: &str,
    index: IndexChanges,
) -> Result<()> {
    let bytes = B64
        .decode(update)
        .map_err(|e| Error::Invalid(format!("The page change wasn't valid base64: {e}")))?;
    // Refuse anything that can't be read back, so one bad write can't damage a page.
    Update::decode_v1(&bytes)
        .map_err(|e| Error::Invalid(format!("The page change couldn't be read: {e}")))?;
    let tx = conn.transaction()?;
    ensure_page(&tx, page_id)?;
    tx.execute(
        "INSERT INTO page_update (page_id, \"update\", origin_device, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![page_id, bytes, device, now_ms()],
    )?;
    tx.execute(
        "UPDATE page SET updated_at = ?2 WHERE id = ?1",
        params![page_id, now_ms()],
    )?;
    write_index(&tx, page_id, &index)?;
    let pending: i64 = tx.query_row(
        "SELECT count(*) FROM page_update WHERE page_id = ?1 AND folded = 0",
        [page_id],
        |r| r.get(0),
    )?;
    tx.commit()?;
    if pending > COMPACT_AFTER {
        compact(conn, page_id)?;
    }
    Ok(())
}

/// Updates search for a page whose content did not change, such as when text has been
/// read out of a PDF that was placed on it earlier.
pub fn reindex(conn: &mut Connection, page_id: &str, index: IndexChanges) -> Result<()> {
    let tx = conn.transaction()?;
    ensure_page(&tx, page_id)?;
    write_index(&tx, page_id, &index)?;
    tx.commit()?;
    Ok(())
}

fn write_index(conn: &Connection, page_id: &str, index: &IndexChanges) -> Result<()> {
    for id in &index.remove {
        search::remove(conn, page_id, id)?;
    }
    for entry in &index.put {
        if entry.object_id.is_empty() {
            return Err(Error::Invalid("A search entry needs an object id.".into()));
        }
        search::put(conn, page_id, &entry.object_id, &entry.kind, &entry.text)?;
    }
    Ok(())
}

/// Folds the update log into one state. Rows that still have to be synced are kept
/// and marked as folded; the rest are deleted.
pub fn compact(conn: &mut Connection, page_id: &str) -> Result<()> {
    let tx = conn.transaction()?;
    let updates = raw_updates(&tx, page_id)?;
    if updates.len() < 2 {
        return Ok(());
    }
    let merged = yrs::merge_updates_v1(&updates)
        .map_err(|e| Error::Corrupt(format!("page {page_id}: {e}")))?;
    tx.execute(
        "INSERT INTO page_doc (page_id, ydoc_state, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (page_id) DO UPDATE SET ydoc_state = ?2, updated_at = ?3",
        params![page_id, merged, now_ms()],
    )?;
    tx.execute(
        "UPDATE page_update SET folded = 1 WHERE page_id = ?1",
        [page_id],
    )?;
    let syncing: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM setting WHERE key = 'sync.account')",
        [],
        |r| r.get(0),
    )?;
    tx.execute(
        "DELETE FROM page_update WHERE page_id = ?1 AND (synced = 1 OR NOT ?2)",
        params![page_id, syncing],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn recent(conn: &Connection, limit: u32) -> Result<Vec<String>> {
    let ids = conn
        .prepare_cached(
            "SELECT v.page_id FROM page_visit v JOIN page p ON p.id = v.page_id
             WHERE p.deleted_at IS NULL ORDER BY v.visited_at DESC LIMIT ?1",
        )?
        .query_map([limit], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(ids)
}

fn ensure_page(conn: &Connection, page_id: &str) -> Result<()> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM page WHERE id = ?1)",
        [page_id],
        |r| r.get(0),
    )?;
    exists.then_some(()).ok_or(Error::NotFound)
}
