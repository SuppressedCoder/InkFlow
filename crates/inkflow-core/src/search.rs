//! Full-text search over page titles, typed text, and text extracted from imports.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::Result;

/// Marks the start and end of a match inside a snippet. The UI turns these into
/// highlights, so they must be characters that never appear in notes.
const OPEN: &str = "\u{2}";
const CLOSE: &str = "\u{3}";

#[derive(Debug, Serialize)]
pub struct Hit {
    pub page_id: String,
    pub object_id: String,
    pub kind: String,
    pub title: String,
    pub section: String,
    pub notebook: String,
    pub snippet: String,
}

pub fn put(
    conn: &Connection,
    page_id: &str,
    object_id: &str,
    kind: &str,
    text: &str,
) -> Result<()> {
    remove(conn, page_id, object_id)?;
    if text.trim().is_empty() {
        return Ok(());
    }
    conn.prepare_cached("INSERT INTO search_doc (page_id, object_id, kind) VALUES (?1, ?2, ?3)")?
        .execute(params![page_id, object_id, kind])?;
    conn.prepare_cached("INSERT INTO search_index (rowid, text) VALUES (?1, ?2)")?
        .execute(params![conn.last_insert_rowid(), text])?;
    Ok(())
}

pub fn remove(conn: &Connection, page_id: &str, object_id: &str) -> Result<()> {
    let rowid: Option<i64> = conn
        .prepare_cached(
            "DELETE FROM search_doc WHERE page_id = ?1 AND object_id = ?2 RETURNING id",
        )?
        .query_row(params![page_id, object_id], |r| r.get(0))
        .optional()?;
    if let Some(rowid) = rowid {
        conn.prepare_cached("DELETE FROM search_index WHERE rowid = ?1")?
            .execute([rowid])?;
    }
    Ok(())
}

/// Turns what someone typed into an FTS5 query: every word must match, and the last
/// one may still be half typed.
fn fts_query(input: &str) -> Option<String> {
    let words = input
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{w}\"*"))
        .collect::<Vec<_>>();
    (!words.is_empty()).then(|| words.join(" "))
}

pub fn query(conn: &Connection, input: &str, limit: u32) -> Result<Vec<Hit>> {
    let Some(fts) = fts_query(input) else {
        return Ok(Vec::new());
    };
    let hits = conn
        .prepare_cached(
            "SELECT d.page_id, d.object_id, d.kind, p.title, s.name, n.name,
                    snippet(search_index, 0, ?2, ?3, '…', 14)
             FROM search_index
             JOIN search_doc d ON d.id = search_index.rowid
             JOIN page p ON p.id = d.page_id AND p.deleted_at IS NULL
             JOIN section s ON s.id = p.section_id AND s.deleted_at IS NULL
             JOIN notebook n ON n.id = s.notebook_id AND n.deleted_at IS NULL
             WHERE search_index MATCH ?1
             ORDER BY d.kind <> 'title', bm25(search_index)
             LIMIT ?4",
        )?
        .query_map(params![fts, OPEN, CLOSE, limit], |r| {
            Ok(Hit {
                page_id: r.get(0)?,
                object_id: r.get(1)?,
                kind: r.get(2)?,
                title: r.get(3)?,
                section: r.get(4)?,
                notebook: r.get(5)?,
                snippet: r.get(6)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(hits)
}

/// All text on one page in reading order of insertion, used as AI context.
pub fn page_text(conn: &Connection, page_id: &str) -> Result<Vec<(String, String, String)>> {
    let rows = conn
        .prepare_cached(
            "SELECT d.object_id, d.kind, i.text FROM search_doc d
             JOIN search_index i ON i.rowid = d.id WHERE d.page_id = ?1 ORDER BY d.id",
        )?
        .query_map([page_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The objects of one page that share words with a question, best match first.
pub fn rank_in_page(conn: &Connection, page_id: &str, question: &str) -> Result<Vec<String>> {
    let words = question
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() > 2)
        .map(|w| format!("\"{w}\"*"))
        .collect::<Vec<_>>();
    if words.is_empty() {
        return Ok(Vec::new());
    }
    let ids = conn
        .prepare_cached(
            "SELECT d.object_id FROM search_index
             JOIN search_doc d ON d.id = search_index.rowid
             WHERE search_index MATCH ?1 AND d.page_id = ?2 ORDER BY bm25(search_index)",
        )?
        .query_map(params![words.join(" OR "), page_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(ids)
}
