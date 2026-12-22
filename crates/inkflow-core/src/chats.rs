//! Stored conversations with Claude, one set per page, and what they cost.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::clock::now_ms;
use crate::error::Result;

#[derive(Debug, Clone, Serialize)]
pub struct Message {
    pub id: String,
    pub role: String,
    pub content: String,
    pub model: String,
    pub created_at: i64,
}

#[derive(Debug, Default, Serialize)]
pub struct Chat {
    pub id: String,
    #[serde(skip)]
    pub recap: String,
    #[serde(skip)]
    pub recap_through: String,
    pub messages: Vec<Message>,
}

/// The newest chat of a page, or an empty one with no id if there is none yet.
pub fn latest(conn: &Connection, page_id: &str) -> Result<Chat> {
    let chat = conn
        .prepare_cached(
            "SELECT id, recap, recap_through FROM chat WHERE page_id = ?1
             ORDER BY created_at DESC, id DESC LIMIT 1",
        )?
        .query_row([page_id], |r| {
            Ok(Chat {
                id: r.get(0)?,
                recap: r.get(1)?,
                recap_through: r.get(2)?,
                messages: Vec::new(),
            })
        })
        .optional()?;
    let Some(mut chat) = chat else {
        return Ok(Chat::default());
    };
    chat.messages = conn
        .prepare_cached(
            "SELECT id, role, content, model, created_at FROM chat_message
             WHERE chat_id = ?1 ORDER BY id",
        )?
        .query_map([&chat.id], |r| {
            Ok(Message {
                id: r.get(0)?,
                role: r.get(1)?,
                content: r.get(2)?,
                model: r.get(3)?,
                created_at: r.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(chat)
}

pub fn create(conn: &Connection, page_id: &str) -> Result<Chat> {
    let id = uuid::Uuid::now_v7().to_string();
    conn.execute(
        "INSERT INTO chat (id, page_id, created_at) VALUES (?1, ?2, ?3)",
        params![id, page_id, now_ms()],
    )?;
    Ok(Chat {
        id,
        ..Chat::default()
    })
}

pub fn add(
    conn: &Connection,
    chat_id: &str,
    role: &str,
    content: &str,
    model: &str,
) -> Result<Message> {
    let message = Message {
        id: uuid::Uuid::now_v7().to_string(),
        role: role.into(),
        content: content.into(),
        model: model.into(),
        created_at: now_ms(),
    };
    conn.execute(
        "INSERT INTO chat_message (id, chat_id, role, content, model, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            message.id,
            chat_id,
            role,
            content,
            model,
            message.created_at
        ],
    )?;
    Ok(message)
}

pub fn remove(conn: &Connection, message_id: &str) -> Result<()> {
    conn.execute("DELETE FROM chat_message WHERE id = ?1", [message_id])?;
    Ok(())
}

pub fn set_recap(conn: &Connection, chat_id: &str, recap: &str, through: &str) -> Result<()> {
    conn.execute(
        "UPDATE chat SET recap = ?2, recap_through = ?3 WHERE id = ?1",
        params![chat_id, recap, through],
    )?;
    Ok(())
}

pub fn add_cost(conn: &Connection, model: &str, cost: i64) -> Result<()> {
    conn.execute(
        "INSERT INTO ai_usage (at, model, cost) VALUES (?1, ?2, ?3)",
        params![now_ms(), model, cost],
    )?;
    Ok(())
}

/// Total cost since a moment, in millionths of a dollar.
pub fn cost_since(conn: &Connection, since: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT coalesce(sum(cost), 0) FROM ai_usage WHERE at >= ?1",
        [since],
        |r| r.get(0),
    )?)
}
