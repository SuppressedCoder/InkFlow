//! Pages written outside the canvas, such as notes that the Claude app adds. Builds the
//! same Yjs text box that the editor makes, so the student can edit the result.

use std::collections::HashMap;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use rusqlite::{params, Connection, OptionalExtension};
use yrs::types::xml::{XmlElementPrelim, XmlElementRef, XmlFragment, XmlFragmentPrelim};
use yrs::types::Attrs;
use yrs::{
    Any, Doc, Map, MapPrelim, ReadTxn, StateVector, Text, Transact, TransactionMut, Xml,
    XmlTextPrelim,
};

use crate::error::{Error, Result};
use crate::pages::{IndexChanges, IndexEntry};

/// Lines the text up with the page title.
const LEFT: f64 = -6.0;
const TOP: f64 = 80.0;
const WIDTH: f64 = 640.0;

enum Node {
    Block {
        name: &'static str,
        attribute: Option<(&'static str, Any)>,
        children: Vec<Node>,
    },
    Text(String, Vec<(&'static str, Any)>),
}

/// One text box holding `markdown`, as a page update and its search entry.
pub fn text_box(markdown: &str) -> (String, IndexChanges) {
    let nodes = parse(markdown);
    let id = uuid::Uuid::now_v7().simple().to_string();
    let doc = Doc::new();
    let objects = doc.get_or_insert_map("objects");
    {
        let mut txn = doc.transact_mut();
        let fields: [(&str, Any); 5] = [
            ("t", "text".into()),
            ("z", Any::from(crate::clock::now_ms() as f64)),
            ("x", Any::from(LEFT)),
            ("y", Any::from(TOP)),
            ("w", Any::from(WIDTH)),
        ];
        let object = objects.insert(&mut txn, id.as_str(), MapPrelim::from(fields));
        let body = object.insert(&mut txn, "body", XmlFragmentPrelim::default());
        write(&mut txn, &body, &nodes);
    }
    let update = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    let mut lines = Vec::new();
    plain(&nodes, &mut lines);
    let index = IndexChanges {
        put: vec![IndexEntry {
            object_id: id,
            kind: "text".into(),
            text: lines.join("\n"),
        }],
        remove: Vec::new(),
    };
    (B64.encode(update), index)
}

fn parse(markdown: &str) -> Vec<Node> {
    let options = Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TABLES | Options::ENABLE_MATH;
    let mut open = vec![("", None, Vec::new())];
    let mut marks: Vec<(&'static str, Any)> = Vec::new();
    let mut cell = "tableCell";
    for event in Parser::new_ext(&one_line_math(markdown), options) {
        match event {
            Event::Start(tag) => match tag {
                Tag::Paragraph => start_block(&mut open, "paragraph", None),
                Tag::Heading { level, .. } => {
                    let level = match level {
                        HeadingLevel::H1 => 1.0,
                        HeadingLevel::H2 => 2.0,
                        _ => 3.0,
                    };
                    start_block(&mut open, "heading", Some(("level", Any::from(level))));
                }
                Tag::BlockQuote(_) => start_block(&mut open, "blockquote", None),
                Tag::CodeBlock(_) => start_block(&mut open, "codeBlock", None),
                Tag::List(Some(first)) => {
                    let first = ("start", Any::from(first as f64));
                    start_block(&mut open, "orderedList", Some(first));
                }
                Tag::List(None) => start_block(&mut open, "bulletList", None),
                Tag::Item => start(&mut open, "listItem", None),
                Tag::Table(_) => {
                    start_block(&mut open, "table", None);
                }
                Tag::TableHead => {
                    cell = "tableHeader";
                    start(&mut open, "tableRow", None);
                }
                Tag::TableRow => {
                    cell = "tableCell";
                    start(&mut open, "tableRow", None);
                }
                Tag::TableCell => {
                    start(&mut open, cell, None);
                    start(&mut open, "paragraph", None);
                }
                Tag::Strong => marks.push(("bold", empty())),
                Tag::Emphasis => marks.push(("italic", empty())),
                Tag::Strikethrough => marks.push(("strike", empty())),
                Tag::Link { dest_url, .. } => {
                    let href = Any::from(dest_url.to_string());
                    marks.push((
                        "link",
                        Any::from(HashMap::from([("href".to_string(), href)])),
                    ));
                }
                _ => {}
            },
            Event::End(tag) => match tag {
                TagEnd::Paragraph
                | TagEnd::Heading(_)
                | TagEnd::BlockQuote(_)
                | TagEnd::CodeBlock
                | TagEnd::List(_)
                | TagEnd::Table
                | TagEnd::TableHead
                | TagEnd::TableRow => end(&mut open),
                TagEnd::Item => {
                    end_loose_text(&mut open);
                    end(&mut open);
                }
                TagEnd::HtmlBlock => end_loose_text(&mut open),
                TagEnd::TableCell => {
                    end(&mut open);
                    end(&mut open);
                }
                TagEnd::Strong | TagEnd::Emphasis | TagEnd::Strikethrough | TagEnd::Link => {
                    marks.pop();
                }
                _ => {}
            },
            Event::Text(text) | Event::Html(text) | Event::InlineHtml(text) => {
                push_text(&mut open, &text, &marks);
            }
            Event::Code(text) => push_text(&mut open, &text, &[("code", empty())]),
            // The editor finds equations by their dollar signs.
            Event::InlineMath(tex) => push_text(&mut open, &format!("${}$", tex.trim()), &[]),
            Event::DisplayMath(tex) => {
                push_text(&mut open, &format!("$${}$$", tex.trim()), &[]);
            }
            Event::SoftBreak => push_text(&mut open, " ", &marks),
            Event::HardBreak => push(&mut open, block("hardBreak")),
            Event::Rule => {
                end_loose_text(&mut open);
                push(&mut open, block("horizontalRule"));
            }
            _ => {}
        }
    }
    end_loose_text(&mut open);
    let mut nodes = open.swap_remove(0).2;
    if nodes.is_empty() {
        nodes.push(block("paragraph"));
    }
    nodes
}

/// Puts each $$...$$ on one line. A line of it that starts with + or - would be a list.
fn one_line_math(markdown: &str) -> String {
    let parts: Vec<&str> = markdown.split("$$").collect();
    let whole = parts.len() % 2 == 1;
    let lines = parts.iter().enumerate().map(|(i, part)| {
        if whole && i % 2 == 1 && !part.contains("```") && !part.contains("\n\n") {
            part.split_whitespace().collect::<Vec<_>>().join(" ")
        } else {
            (*part).to_string()
        }
    });
    lines.collect::<Vec<_>>().join("$$")
}

type Open = (&'static str, Option<(&'static str, Any)>, Vec<Node>);

fn empty() -> Any {
    Any::from(HashMap::<String, Any>::new())
}

fn block(name: &'static str) -> Node {
    Node::Block {
        name,
        attribute: None,
        children: Vec::new(),
    }
}

fn start(open: &mut Vec<Open>, name: &'static str, attribute: Option<(&'static str, Any)>) {
    open.push((name, attribute, Vec::new()));
}

/// The editor removes a block that sits inside a paragraph, so loose text ends first.
fn start_block(open: &mut Vec<Open>, name: &'static str, attribute: Option<(&'static str, Any)>) {
    end_loose_text(open);
    start(open, name, attribute);
}

fn end(open: &mut Vec<Open>) {
    if open.len() < 2 {
        return;
    }
    let Some((name, attribute, mut children)) = open.pop() else {
        return;
    };
    if name == "codeBlock" {
        // Markdown ends a code block with a line break that the editor would show.
        if let Some(Node::Text(text, _)) = children.last_mut() {
            text.truncate(text.trim_end_matches('\n').len());
        }
    }
    // The editor removes an item that doesn't begin with a paragraph, and an empty quote.
    let begins_well = match children.first() {
        Some(Node::Block { name: first, .. }) => name != "listItem" || *first == "paragraph",
        _ => !matches!(name, "listItem" | "blockquote"),
    };
    if !begins_well {
        children.insert(0, block("paragraph"));
    }
    push(
        open,
        Node::Block {
            name,
            attribute,
            children,
        },
    );
}

fn push(open: &mut [Open], node: Node) {
    if let Some(parent) = open.last_mut() {
        parent.2.push(node);
    }
}

/// Text in a short list has no paragraph around it in Markdown, but the editor needs one.
fn push_text(open: &mut Vec<Open>, text: &str, marks: &[(&'static str, Any)]) {
    let holds_text = |name| matches!(name, "paragraph" | "heading" | "codeBlock");
    if !open.last().is_some_and(|parent| holds_text(parent.0)) {
        if text.trim().is_empty() {
            return;
        }
        start(open, "paragraph", None);
    }
    let marks = match open.last() {
        Some(("codeBlock", ..)) => Vec::new(),
        _ => marks.to_vec(),
    };
    push(open, Node::Text(text.to_string(), marks));
}

fn end_loose_text(open: &mut Vec<Open>) {
    if open.last().is_some_and(|parent| parent.0 == "paragraph") {
        end(open);
    }
}

fn write<F: XmlFragment>(txn: &mut TransactionMut<'_>, parent: &F, nodes: &[Node]) {
    let mut line = None;
    for node in nodes {
        match node {
            Node::Text(text, marks) => {
                let target =
                    line.get_or_insert_with(|| parent.push_back(txn, XmlTextPrelim::new("")));
                let marks: Attrs = marks
                    .iter()
                    .map(|(k, v)| ((*k).into(), v.clone()))
                    .collect();
                let at = target.len(txn);
                target.insert_with_attributes(txn, at, text, marks);
            }
            Node::Block {
                name,
                attribute,
                children,
            } => {
                line = None;
                let element: XmlElementRef = parent.push_back(txn, XmlElementPrelim::empty(*name));
                if let Some((key, value)) = attribute {
                    element.insert_attribute(txn, *key, value.clone());
                }
                write(txn, &element, children);
            }
        }
    }
}

/// One line per block of text, as the editor saves it for search.
fn plain(nodes: &[Node], lines: &mut Vec<String>) {
    let mut line = String::new();
    for node in nodes {
        match node {
            Node::Text(text, _) => line.push_str(text),
            Node::Block {
                name: "hardBreak", ..
            } => line.push('\n'),
            Node::Block {
                name: "tableRow",
                children,
                ..
            } => lines.push(row_text(children)),
            Node::Block { children, .. } => plain(children, lines),
        }
    }
    if !line.trim().is_empty() {
        lines.push(line);
    }
}

/// One line for a row of a table, with tabs between the cells.
fn row_text(cells: &[Node]) -> String {
    let texts = cells.iter().map(|cell| {
        let mut lines = Vec::new();
        plain(std::slice::from_ref(cell), &mut lines);
        lines.join(" ")
    });
    texts.collect::<Vec<_>>().join("\t")
}

/// How many pen strokes and pictures a page has. Neither can be read as text.
pub fn count_drawings(updates: &[Vec<u8>]) -> Result<(usize, usize)> {
    use yrs::updates::decoder::Decode;
    let doc = Doc::new();
    let objects = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut();
    let damaged = |e: String| Error::Corrupt(format!("a page couldn't be read: {e}"));
    for bytes in updates {
        let update = yrs::Update::decode_v1(bytes).map_err(|e| damaged(e.to_string()))?;
        txn.apply_update(update)
            .map_err(|e| damaged(e.to_string()))?;
    }
    let mut counts = (0, 0);
    for (_, value) in objects.iter(&txn) {
        let yrs::Out::Any(Any::Map(object)) = value else {
            continue;
        };
        match object.get("t") {
            Some(Any::String(kind)) if &**kind == "ink" => counts.0 += 1,
            Some(Any::String(kind)) if &**kind == "image" => counts.1 += 1,
            _ => {}
        }
    }
    Ok(counts)
}

/// A sort key after the last page of a section, in the scheme of `src/lib/sort-key.ts`.
pub fn last_key(conn: &Connection, section_id: &str) -> Result<String> {
    let last: Option<String> = conn
        .query_row(
            "SELECT sort_key FROM page WHERE section_id = ?1 ORDER BY sort_key DESC LIMIT 1",
            params![section_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(last.map_or_else(|| "a0".into(), |key| key_after(&key)))
}

/// A key starts with a whole number whose first letter gives its length; the next key is
/// that number plus one.
fn key_after(key: &str) -> String {
    const DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    let bytes = key.as_bytes();
    let length = match bytes.first() {
        Some(head @ b'a'..=b'y') => usize::from(head - b'a') + 2,
        Some(head @ b'A'..=b'Z') => usize::from(b'Z' - head) + 2,
        _ => return format!("{key}V"),
    };
    let Some(number) = bytes.get(..length) else {
        return format!("{key}V");
    };
    let mut number = number.to_vec();
    for digit in number[1..].iter_mut().rev() {
        match DIGITS.iter().position(|d| d == digit) {
            Some(61) => *digit = b'0',
            Some(at) => {
                *digit = DIGITS[at + 1];
                return String::from_utf8_lossy(&number).into_owned();
            }
            None => return format!("{key}V"),
        }
    }
    match number[0] {
        b'Z' => return "a0".into(),
        head if head >= b'a' => number.push(b'0'),
        _ => {
            number.pop();
        }
    }
    number[0] += 1;
    String::from_utf8_lossy(&number).into_owned()
}

#[cfg(test)]
mod tests {
    use super::{key_after, parse, plain, Node};

    fn outline(nodes: &[Node]) -> String {
        let parts = nodes.iter().map(|node| match node {
            Node::Text(text, _) => format!("{text:?}"),
            Node::Block { name, children, .. } => format!("{name}({})", outline(children)),
        });
        parts.collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn blocks_never_sit_inside_a_paragraph() {
        for (markdown, expected) in [
            (
                "1. Run this:\n   ```\n   ls\n   ```\n   > ok\n",
                r#"orderedList(listItem(paragraph("Run this:") codeBlock("ls") blockquote(paragraph("ok"))))"#,
            ),
            (
                "- ```\n  ls\n  ```\n",
                r#"bulletList(listItem(paragraph() codeBlock("ls")))"#,
            ),
            (
                "<br>\n\nAfter\n\n---\n",
                r#"paragraph("<br>\n") paragraph("After") horizontalRule()"#,
            ),
            (">\n", "blockquote(paragraph())"),
        ] {
            assert_eq!(outline(&parse(markdown)), expected);
        }
    }

    #[test]
    fn a_table_is_saved_for_search_row_by_row() {
        let mut lines = Vec::new();
        let table = "Before\n\n| Stage | ATP |\n| --- | --- |\n| **Glycolysis** | 2 |\n| Fermentation | |\n\nAfter";
        plain(&parse(table), &mut lines);
        let rows = [
            "Before",
            "Stage\tATP",
            "Glycolysis\t2",
            "Fermentation\t",
            "After",
        ];
        assert_eq!(lines, rows);
    }

    #[test]
    fn math_keeps_its_latex() {
        let nodes =
            parse("So $a_1 b_1 \\{x\\}$ holds.\n\n$$\nx \\\\\n+ y\n$$\n\nIt costs $5 or $6.");
        let mut lines = Vec::new();
        plain(&nodes, &mut lines);
        assert_eq!(
            lines,
            [
                "So $a_1 b_1 \\{x\\}$ holds.",
                "$$x \\\\ + y$$",
                "It costs $5 or $6."
            ]
        );
    }

    #[test]
    fn the_next_key_always_sorts_after() {
        for (key, next) in [
            ("a0", "a1"),
            ("a0V", "a1"),
            ("a9", "aA"),
            ("az", "b00"),
            ("bzz", "c000"),
            ("Zz", "a0"),
            ("Yzz", "Z0"),
        ] {
            assert_eq!(key_after(key), next);
            assert!(next > key);
        }
    }
}
