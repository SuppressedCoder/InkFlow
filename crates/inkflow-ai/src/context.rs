//! Turns the open page into text for Claude.

use std::collections::{HashMap, HashSet};
use std::fmt::Write;

use inkflow_core::{search, Core};
use serde::Deserialize;

use crate::error::Error;

/// About 60,000 tokens. Longer pages, such as an imported textbook, are cut down to the
/// parts that fit the question, which also keeps requests at the lower price.
const MAX_CHARS: usize = 240_000;

/// One object on the page, in reading order.
#[derive(Debug, Clone, Deserialize)]
pub struct Item {
    pub id: String,
    /// What people call it, such as "Page 3 of Lecture.pdf".
    pub label: String,
    #[serde(default)]
    pub visible: bool,
}

/// The short name an object goes by in answers. Ids are random, so five characters are
/// enough to tell the objects of one page apart, and they stay the same between questions.
pub fn cite_id(id: &str) -> &str {
    id.get(..5).unwrap_or(id)
}

pub fn page_context(
    core: &Core,
    page_id: &str,
    title: &str,
    items: &[Item],
    question: &str,
) -> Result<String, Error> {
    let conn = core.conn();
    let texts: HashMap<String, String> = search::page_text(&conn, page_id)?
        .into_iter()
        .filter(|(_, kind, _)| kind != "title")
        .map(|(id, _, text)| (id, text))
        .collect();
    let total: usize = texts.values().map(String::len).sum();
    let chosen: Option<HashSet<&str>> = if total <= MAX_CHARS {
        None
    } else {
        let ranked = search::rank_in_page(&conn, page_id, question)?;
        Some(choose(items, &texts, &ranked))
    };
    drop(conn);

    let mut out = format!("<page title=\"{}\">\n", title.replace('"', "'"));
    for item in items {
        let Some(text) = texts.get(&item.id) else {
            continue;
        };
        if chosen.as_ref().is_some_and(|c| !c.contains(&*item.id)) {
            continue;
        }
        let label = item.label.replace('"', "'");
        let id = cite_id(&item.id);
        let _ = writeln!(out, "<item id=\"{id}\" from=\"{label}\">\n{text}\n</item>");
    }
    if chosen.is_some() {
        out.push_str("<note>This page is long, so only the parts most related to the question are included.</note>\n");
    }
    out.push_str("</page>");
    Ok(out)
}

/// What is on screen first, then the best matches with the item after each, then the rest
/// from the top, until the space is used up.
fn choose<'a>(
    items: &'a [Item],
    texts: &HashMap<String, String>,
    ranked: &[String],
) -> HashSet<&'a str> {
    let place: HashMap<&str, usize> = items
        .iter()
        .enumerate()
        .map(|(i, item)| (&*item.id, i))
        .collect();
    let matches = ranked
        .iter()
        .filter_map(|id| place.get(id.as_str()))
        .flat_map(|&i| [i, i + 1]);
    let visible = (0..items.len()).filter(|&i| items[i].visible);
    let mut chosen = HashSet::new();
    let mut used = 0;
    for i in visible.chain(matches).chain(0..items.len()) {
        let Some(item) = items.get(i) else { continue };
        let Some(text) = texts.get(&item.id) else {
            continue;
        };
        if chosen.contains(&*item.id) || used + text.len() > MAX_CHARS {
            continue;
        }
        used += text.len();
        chosen.insert(&*item.id);
    }
    chosen
}
