//! Flashcards and when to show them again. The timing comes from FSRS, which models how
//! well each card is remembered and picks the day that recall drops to 90%.

use chrono::DateTime;
use rs_fsrs::{Card as Memory, Rating, State, FSRS};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use serde_json::json;

use crate::clock::{now_ms, Clock};
use crate::error::{Error, Result};
use crate::tree::{self, Fields, Table};

const RATINGS: [Rating; 4] = [Rating::Again, Rating::Hard, Rating::Good, Rating::Easy];

#[derive(Debug, Clone, Serialize)]
pub struct Card {
    pub id: String,
    pub page_id: String,
    pub object_id: Option<String>,
    pub front: String,
    pub back: String,
    pub due: i64,
    pub state: i64,
    pub reps: i64,
    pub lapses: i64,
    pub page: String,
    pub notebook: String,
    /// Milliseconds until the card would return for each rating, from again to easy.
    pub next: [i64; 4],
    #[serde(skip)]
    memory: Memory,
}

const SELECT: &str = "SELECT c.id, c.page_id, c.object_id, c.front, c.back, c.due, c.state,
    c.stability, c.difficulty, c.reps, c.lapses, c.last_review, p.title, p.notebook
    FROM card c JOIN live_page p ON p.id = c.page_id WHERE c.deleted_at IS NULL";

fn time(ms: i64) -> DateTime<chrono::Utc> {
    DateTime::from_timestamp_millis(ms).unwrap_or_default()
}

fn read(r: &Row<'_>, now: i64) -> rusqlite::Result<Card> {
    let state: i64 = r.get(6)?;
    let reps: i64 = r.get(9)?;
    let lapses: i64 = r.get(10)?;
    let memory = Memory {
        due: time(r.get(5)?),
        stability: r.get(7)?,
        difficulty: r.get(8)?,
        reps: reps as i32,
        lapses: lapses as i32,
        state: match state {
            1 => State::Learning,
            2 => State::Review,
            3 => State::Relearning,
            _ => State::New,
        },
        last_review: time(r.get(11)?),
        ..Memory::default()
    };
    let options = FSRS::default().repeat(memory.clone(), time(now));
    Ok(Card {
        id: r.get(0)?,
        page_id: r.get(1)?,
        object_id: r.get(2)?,
        front: r.get(3)?,
        back: r.get(4)?,
        due: r.get(5)?,
        state,
        reps,
        lapses,
        page: r.get(12)?,
        notebook: r.get(13)?,
        next: RATINGS.map(|rating| options[&rating].card.due.timestamp_millis() - now),
        memory,
    })
}

pub fn get(conn: &Connection, id: &str) -> Result<Card> {
    conn.prepare_cached(&format!("{SELECT} AND c.id = ?1"))?
        .query_row([id], |r| read(r, now_ms()))
        .optional()?
        .ok_or(Error::NotFound)
}

pub fn of_page(conn: &Connection, page_id: &str) -> Result<Vec<Card>> {
    let now = now_ms();
    let cards = conn
        .prepare_cached(&format!("{SELECT} AND c.page_id = ?1 ORDER BY c.id"))?
        .query_map([page_id], |r| read(r, now))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(cards)
}

/// Cards to study before `until`, the end of the student's day. Cards being learned come
/// first because minutes matter to them, then the longest overdue, then new ones.
pub fn due(
    conn: &Connection,
    until: i64,
    notebook_id: Option<&str>,
    page_id: Option<&str>,
) -> Result<Vec<Card>> {
    let now = now_ms();
    let cards = conn
        .prepare_cached(&format!(
            "{SELECT} AND c.due < ?1 AND (?2 IS NULL OR p.notebook_id = ?2)
             AND (?3 IS NULL OR c.page_id = ?3)
             ORDER BY c.state = 0, c.state = 2, c.due, c.id"
        ))?
        .query_map(params![until, notebook_id, page_id], |r| read(r, now))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(cards)
}

pub fn count_due(conn: &Connection, until: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT count(*) FROM card c JOIN live_page p ON p.id = c.page_id
         WHERE c.deleted_at IS NULL AND c.due < ?1",
        [until],
        |r| r.get(0),
    )?)
}

fn schedule(memory: &Memory) -> Fields {
    let fields = json!({
        "due": memory.due.timestamp_millis(),
        "state": memory.state as i64,
        "stability": memory.stability,
        "difficulty": memory.difficulty,
        "reps": memory.reps,
        "lapses": memory.lapses,
        "last_review": memory.last_review.timestamp_millis(),
    });
    fields.as_object().cloned().unwrap_or_default()
}

/// Records how well a card was remembered and moves it to its next day.
pub fn review(
    conn: &mut Connection,
    clock: &Clock,
    id: &str,
    rating: u8,
    elapsed_ms: i64,
) -> Result<Card> {
    let Some(rating) = RATINGS.get(usize::from(rating).wrapping_sub(1)).copied() else {
        return Err(Error::Invalid("A rating is between 1 and 4.".into()));
    };
    let card = get(conn, id)?;
    let now = now_ms();
    let next = FSRS::default().next(card.memory.clone(), time(now), rating);
    let before = serde_json::to_string(&schedule(&card.memory))?;
    // The log goes first: should InkFlow stop in between, the card is just due again.
    conn.execute(
        "INSERT INTO review_log (id, card_id, rating, state, reviewed_at, elapsed_ms, before)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            uuid::Uuid::now_v7().to_string(),
            id,
            rating as i64,
            card.state,
            now,
            elapsed_ms.clamp(0, 10 * 60 * 1000),
            before
        ],
    )?;
    tree::patch(conn, clock, Table::Card, id, schedule(&next.card))?;
    get(conn, id)
}

/// Takes back the last review of a card.
pub fn unreview(conn: &mut Connection, clock: &Clock, id: &str) -> Result<Card> {
    let last: Option<(String, String)> = conn
        .query_row(
            "SELECT id, before FROM review_log WHERE card_id = ?1 AND undone = 0
             ORDER BY id DESC LIMIT 1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (log, before) = last.ok_or(Error::NotFound)?;
    tree::patch(conn, clock, Table::Card, id, serde_json::from_str(&before)?)?;
    conn.execute(
        "UPDATE review_log SET undone = 1, synced = 0 WHERE id = ?1",
        [log],
    )?;
    get(conn, id)
}
