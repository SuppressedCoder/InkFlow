//! Notebooks, section groups, sections, pages, flashcards, and quizzes. They share one generic
//! read/patch path so that per-field clocks and sync work the same for each.

use rusqlite::types::{Value as Sql, ValueRef};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::clock::{now_ms, Clock};
use crate::error::{Error, Result};
use crate::search;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Table {
    Notebook,
    SectionGroup,
    Section,
    Page,
    Card,
    Quiz,
}

impl Table {
    pub const ALL: [Table; 6] = [
        Table::Notebook,
        Table::SectionGroup,
        Table::Section,
        Table::Page,
        Table::Card,
        Table::Quiz,
    ];
    /// What the sidebar shows.
    const TREE: [Table; 4] = [
        Table::Notebook,
        Table::SectionGroup,
        Table::Section,
        Table::Page,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Table::Notebook => "notebook",
            Table::SectionGroup => "section_group",
            Table::Section => "section",
            Table::Page => "page",
            Table::Card => "card",
            Table::Quiz => "quiz",
        }
    }

    /// Fields the UI may write. `deleted_at` is here so that delete, undo, and sync
    /// all go through the same path.
    pub fn fields(self) -> &'static [&'static str] {
        match self {
            Table::Notebook => &["name", "color", "icon", "sort_key", "deleted_at"],
            Table::SectionGroup => &[
                "notebook_id",
                "parent_group_id",
                "name",
                "sort_key",
                "deleted_at",
            ],
            Table::Section => &[
                "notebook_id",
                "group_id",
                "name",
                "color",
                "sort_key",
                "deleted_at",
            ],
            Table::Page => &[
                "section_id",
                "parent_page_id",
                "title",
                "template",
                "paper_size",
                "favorite",
                "sort_key",
                "deleted_at",
            ],
            Table::Card => &[
                "page_id",
                "object_id",
                "front",
                "back",
                "due",
                "state",
                "stability",
                "difficulty",
                "reps",
                "lapses",
                "last_review",
                "deleted_at",
            ],
            Table::Quiz => &["page_id", "title", "questions", "deleted_at"],
        }
    }

    fn required(self) -> &'static [&'static str] {
        match self {
            Table::Notebook => &["sort_key"],
            Table::SectionGroup | Table::Section => &["notebook_id", "sort_key"],
            Table::Page => &["section_id", "sort_key"],
            Table::Card => &["page_id", "front", "back"],
            Table::Quiz => &["page_id", "title", "questions"],
        }
    }
}

pub type Fields = Map<String, Value>;

fn to_sql(value: &Value) -> Sql {
    match value {
        Value::Null => Sql::Null,
        Value::Bool(b) => Sql::Integer(*b as i64),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Sql::Integer(i),
            None => Sql::Real(n.as_f64().unwrap_or(0.0)),
        },
        Value::String(s) => Sql::Text(s.clone()),
        other => Sql::Text(other.to_string()),
    }
}

pub(crate) fn to_json(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null | ValueRef::Blob(_) => Value::Null,
        ValueRef::Integer(i) => json!(i),
        ValueRef::Real(f) => json!(f),
        ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
    }
}

fn check_fields(table: Table, fields: &Fields) -> Result<()> {
    for key in fields.keys() {
        if !table.fields().contains(&key.as_str()) {
            return Err(Error::Invalid(format!(
                "{} has no field called {key}.",
                table.name()
            )));
        }
    }
    Ok(())
}

fn row(conn: &Connection, table: Table, id: &str) -> Result<Value> {
    let columns = ["id", "created_at", "updated_at"]
        .iter()
        .chain(table.fields())
        .copied()
        .collect::<Vec<_>>();
    let sql = format!(
        "SELECT {} FROM {} WHERE id = ?1",
        columns.join(", "),
        table.name()
    );
    conn.prepare_cached(&sql)?
        .query_row([id], |r| read_row(r, &columns))
        .optional()?
        .ok_or(Error::NotFound)
}

fn read_row(r: &rusqlite::Row<'_>, columns: &[&str]) -> rusqlite::Result<Value> {
    let mut out = Map::with_capacity(columns.len());
    for (i, column) in columns.iter().enumerate() {
        out.insert((*column).to_string(), to_json(r.get_ref(i)?));
    }
    Ok(Value::Object(out))
}

pub fn create(conn: &mut Connection, clock: &Clock, table: Table, fields: Fields) -> Result<Value> {
    check_fields(table, &fields)?;
    for key in table.required() {
        if !fields.get(*key).is_some_and(Value::is_string) {
            return Err(Error::Invalid(format!("{} needs {key}.", table.name())));
        }
    }
    let id = uuid::Uuid::now_v7().to_string();
    let tx = conn.transaction()?;
    insert_stub(&tx, table, &id)?;
    let stamp = clock.tick();
    write_fields(&tx, table, &id, &fields, |_| stamp.clone())?;
    let created = row(&tx, table, &id)?;
    tx.commit()?;
    Ok(created)
}

pub fn patch(
    conn: &mut Connection,
    clock: &Clock,
    table: Table,
    id: &str,
    fields: Fields,
) -> Result<Value> {
    check_fields(table, &fields)?;
    let tx = conn.transaction()?;
    row(&tx, table, id)?;
    check_no_cycle(&tx, table, id, &fields)?;
    let stamp = clock.tick();
    write_fields(&tx, table, id, &fields, |_| stamp.clone())?;
    let updated = row(&tx, table, id)?;
    tx.commit()?;
    Ok(updated)
}

/// Inserts an empty row whose required columns are placeholders until fields are written.
pub(crate) fn insert_stub(tx: &Connection, table: Table, id: &str) -> Result<()> {
    let mut columns = vec!["id", "created_at", "updated_at"];
    columns.extend(table.required());
    let blanks = vec!["''"; table.required().len()].join(", ");
    let sql = format!(
        "INSERT OR IGNORE INTO {} ({}) VALUES (?1, ?2, ?2, {blanks})",
        table.name(),
        columns.join(", ")
    );
    tx.execute(&sql, params![id, now_ms()])?;
    Ok(())
}

pub(crate) fn write_fields(
    tx: &Connection,
    table: Table,
    id: &str,
    fields: &Fields,
    stamp: impl Fn(&str) -> String,
) -> Result<()> {
    if fields.is_empty() {
        return Ok(());
    }
    let clocks: String = tx.query_row(
        &format!("SELECT clocks FROM {} WHERE id = ?1", table.name()),
        [id],
        |r| r.get(0),
    )?;
    let mut clocks: Map<String, Value> = serde_json::from_str(&clocks)?;
    for (key, value) in fields {
        // `key` was checked against the table's own field list, so it is safe in SQL.
        let sql = format!("UPDATE {} SET {key} = ?2 WHERE id = ?1", table.name());
        tx.prepare_cached(&sql)?
            .execute(params![id, to_sql(value)])?;
        clocks.insert(key.clone(), json!(stamp(key)));
    }
    tx.execute(
        &format!(
            "UPDATE {} SET clocks = ?2, dirty = 1, updated_at = ?3 WHERE id = ?1",
            table.name()
        ),
        params![id, serde_json::to_string(&clocks)?, now_ms()],
    )?;
    if table == Table::Page {
        if let Some(title) = fields.get("title").and_then(Value::as_str) {
            search::put(tx, id, "", "title", title)?;
        }
    }
    Ok(())
}

/// Rejects moving a page or section group inside itself.
pub(crate) fn check_no_cycle(
    conn: &Connection,
    table: Table,
    id: &str,
    fields: &Fields,
) -> Result<()> {
    let column = match table {
        Table::Page => "parent_page_id",
        Table::SectionGroup => "parent_group_id",
        _ => return Ok(()),
    };
    let mut parent = fields.get(column).and_then(Value::as_str).map(String::from);
    let sql = format!("SELECT {column} FROM {} WHERE id = ?1", table.name());
    let mut steps = 0;
    while let Some(current) = parent {
        steps += 1;
        if current == id || steps > 1000 {
            return Err(Error::Invalid(
                "An item can't be moved inside itself.".into(),
            ));
        }
        parent = conn
            .query_row(&sql, [&current], |r| r.get(0))
            .optional()?
            .flatten();
    }
    Ok(())
}

/// Everything the sidebar needs: all rows that aren't deleted, nor in a deleted group, in display order.
pub fn load(conn: &Connection) -> Result<Value> {
    let mut out = Map::new();
    for table in Table::TREE {
        let columns = ["id", "created_at", "updated_at"]
            .iter()
            .chain(table.fields().iter().filter(|f| **f != "deleted_at"))
            .copied()
            .collect::<Vec<_>>();
        let hidden = match table {
            Table::Section => {
                "AND NOT EXISTS (SELECT 1 FROM section_group g
                   WHERE g.id = section.group_id AND g.deleted_at IS NOT NULL)"
            }
            _ => "",
        };
        let sql = format!(
            "SELECT {} FROM {} WHERE deleted_at IS NULL {hidden} ORDER BY sort_key, id",
            columns.join(", "),
            table.name()
        );
        let rows = conn
            .prepare_cached(&sql)?
            .query_map([], |r| read_row(r, &columns))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        out.insert(table.name().into(), Value::Array(rows));
    }
    Ok(Value::Object(out))
}

/// Deleted items, newest first, for the trash list.
pub fn trash(conn: &Connection) -> Result<Vec<Value>> {
    let sql = "SELECT 'notebook' AS tbl, id, name, deleted_at FROM notebook WHERE deleted_at IS NOT NULL
        UNION ALL SELECT 'section_group', id, name, deleted_at FROM section_group WHERE deleted_at IS NOT NULL
        UNION ALL SELECT 'section', id, name, deleted_at FROM section WHERE deleted_at IS NOT NULL
        UNION ALL SELECT 'page', id, title, deleted_at FROM page WHERE deleted_at IS NOT NULL
        ORDER BY 4 DESC LIMIT 500";
    let rows = conn
        .prepare_cached(sql)?
        .query_map([], |r| read_row(r, &["table", "id", "name", "deleted_at"]))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}
