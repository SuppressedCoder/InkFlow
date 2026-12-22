//! The file that adds InkFlow to the Claude app: a small archive whose manifest says how
//! to start the connector. The connector is InkFlow itself, so it updates with the app.

use std::io::{Cursor, Write};
use std::path::Path;

use serde_json::{json, Value};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

const ABOUT: &str = "InkFlow runs this connector from its own program, so this file holds no \
    code. Open InkFlow and choose Settings > Claude app to set it up again.\n";

fn manifest(program: &Path, library: &Path) -> Value {
    json!({
        "manifest_version": "0.3",
        "name": "inkflow",
        "display_name": "InkFlow",
        "version": env!("CARGO_PKG_VERSION"),
        "description": "Study your InkFlow notes with Claude: search and read pages, and add flashcards and summaries.",
        "author": { "name": "InkFlow" },
        "icon": "icon.png",
        "server": {
            "type": "binary",
            "entry_point": "about.txt",
            "mcp_config": {
                "command": program,
                "args": ["mcp", library],
            },
        },
        "tools": [
            { "name": "list_notebooks", "description": "Lists notebooks, sections, and pages" },
            { "name": "search_notes", "description": "Finds pages by the words in them" },
            { "name": "read_page", "description": "Reads the text of a page" },
            { "name": "list_flashcards", "description": "Lists the flashcards of a page" },
            { "name": "add_flashcards", "description": "Adds flashcards to a page" },
            { "name": "create_page", "description": "Adds a page of typed notes" },
        ],
    })
}

/// The bytes of `InkFlow.mcpb`, for the copy of InkFlow at `program`.
pub fn pack(program: &Path, library: &Path, icon: &[u8]) -> Result<Vec<u8>, String> {
    let manifest =
        serde_json::to_vec_pretty(&manifest(program, library)).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let plain = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for (name, data) in [
        ("manifest.json", manifest.as_slice()),
        ("icon.png", icon),
        ("about.txt", ABOUT.as_bytes()),
    ] {
        zip.start_file(name, plain).map_err(|e| e.to_string())?;
        zip.write_all(data).map_err(|e| e.to_string())?;
    }
    let done = zip.finish().map_err(|e| e.to_string())?;
    Ok(done.into_inner())
}
