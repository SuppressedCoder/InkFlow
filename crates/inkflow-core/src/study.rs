//! Quizzes, and what the study dashboard shows.

use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::Value;

use crate::clock::now_ms;
use crate::error::{Error, Result};

#[derive(Debug, Serialize)]
pub struct Quiz {
    pub id: String,
    pub page_id: String,
    pub page: String,
    pub title: String,
    pub questions: Value,
    pub created_at: i64,
    /// The newest result, as right answers out of all.
    pub last: Option<(i64, i64)>,
    pub taken_at: Option<i64>,
}

/// Quizzes of one page, or of every page, newest first.
pub fn quizzes(conn: &Connection, page_id: Option<&str>) -> Result<Vec<Quiz>> {
    let rows = conn
        .prepare_cached(
            "SELECT q.id, q.page_id, p.title, q.title, q.questions, q.created_at,
                    r.correct, r.total, r.taken_at
             FROM quiz q JOIN live_page p ON p.id = q.page_id
             LEFT JOIN quiz_result r ON r.id =
               (SELECT max(id) FROM quiz_result WHERE quiz_id = q.id)
             WHERE q.deleted_at IS NULL AND (?1 IS NULL OR q.page_id = ?1)
             ORDER BY q.id DESC LIMIT 200",
        )?
        .query_map([page_id], |r| {
            let questions: String = r.get(4)?;
            let correct: Option<i64> = r.get(6)?;
            Ok(Quiz {
                id: r.get(0)?,
                page_id: r.get(1)?,
                page: r.get(2)?,
                title: r.get(3)?,
                questions: serde_json::from_str(&questions).unwrap_or(Value::Array(Vec::new())),
                created_at: r.get(5)?,
                last: correct.zip(r.get(7)?),
                taken_at: r.get(8)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn finish_quiz(conn: &Connection, quiz_id: &str, answers: &[bool]) -> Result<()> {
    if answers.is_empty() {
        return Err(Error::Invalid("A result needs at least one answer.".into()));
    }
    conn.execute(
        "INSERT INTO quiz_result (id, quiz_id, answers, correct, total, taken_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            uuid::Uuid::now_v7().to_string(),
            quiz_id,
            serde_json::to_string(answers)?,
            answers.iter().filter(|right| **right).count() as i64,
            answers.len() as i64,
            now_ms()
        ],
    )?;
    Ok(())
}

pub fn add_time(conn: &Connection, device: &str, page_id: &str, day: &str, ms: i64) -> Result<()> {
    conn.prepare_cached(
        "INSERT INTO study_time (day, page_id, device, ms) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT DO UPDATE SET ms = ms + excluded.ms, synced = 0",
    )?
    .execute(params![day, page_id, device, ms.clamp(0, 3_600_000)])?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct NotebookStats {
    pub id: String,
    pub name: String,
    pub color: String,
    pub due: i64,
    pub cards: i64,
    /// Time spent since the day asked for.
    pub ms: i64,
}

#[derive(Debug, Serialize)]
pub struct Stats {
    /// Answers given to cards and quiz questions on each past day.
    pub answers: Vec<i64>,
    /// Cards that come due on each coming day. The first day includes everything overdue.
    pub ahead: Vec<i64>,
    /// Of the reviews of learned cards in the past 30 days: remembered, and all.
    pub recalled: (i64, i64),
    pub notebooks: Vec<NotebookStats>,
}

/// `past` and `ahead` hold the moments at which days begin, in order, with one more at
/// the end. The UI makes them, because only it knows the time zone.
pub fn stats(conn: &Connection, past: &[i64], ahead: &[i64], since_day: &str) -> Result<Stats> {
    let (Some(&first), Some(&last)) = (past.first(), past.last()) else {
        return Err(Error::Invalid("The days are missing.".into()));
    };
    let Some(&until) = ahead.get(1) else {
        return Err(Error::Invalid("The coming days are missing.".into()));
    };

    let mut answers = vec![0; past.len() - 1];
    let mut done = conn.prepare_cached(
        "SELECT reviewed_at, 1 FROM review_log WHERE undone = 0 AND reviewed_at >= ?1 AND reviewed_at < ?2
         UNION ALL
         SELECT taken_at, total FROM quiz_result WHERE taken_at >= ?1 AND taken_at < ?2",
    )?;
    for row in done.query_map([first, last], |r| Ok((r.get(0)?, r.get(1)?)))? {
        let (at, count): (i64, i64) = row?;
        answers[past.partition_point(|&day| day <= at) - 1] += count;
    }

    let mut coming = vec![0; ahead.len() - 1];
    let mut due = conn.prepare_cached(
        "SELECT c.due FROM card c JOIN live_page p ON p.id = c.page_id
         WHERE c.deleted_at IS NULL AND c.due < ?1",
    )?;
    for at in due.query_map([ahead.last()], |r| r.get(0))? {
        let at: i64 = at?;
        coming[ahead.partition_point(|&day| day <= at).max(1) - 1] += 1;
    }

    let recalled = conn.query_row(
        "SELECT coalesce(sum(rating > 1), 0), count(*) FROM review_log
         WHERE state = 2 AND undone = 0 AND reviewed_at >= ?1",
        [now_ms() - 30 * 24 * 60 * 60 * 1000],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    let notebooks = conn
        .prepare_cached(
            "SELECT n.id, n.name, n.color,
               (SELECT count(*) FROM card c JOIN live_page p ON p.id = c.page_id
                WHERE p.notebook_id = n.id AND c.deleted_at IS NULL AND c.due < ?1),
               (SELECT count(*) FROM card c JOIN live_page p ON p.id = c.page_id
                WHERE p.notebook_id = n.id AND c.deleted_at IS NULL),
               (SELECT coalesce(sum(t.ms), 0) FROM study_time t JOIN live_page p ON p.id = t.page_id
                WHERE p.notebook_id = n.id AND t.day >= ?2)
             FROM notebook n WHERE n.deleted_at IS NULL ORDER BY n.sort_key, n.id",
        )?
        .query_map(params![until, since_day], |r| {
            Ok(NotebookStats {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
                due: r.get(3)?,
                cards: r.get(4)?,
                ms: r.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Stats {
        answers,
        ahead: coming,
        recalled,
        notebooks,
    })
}
