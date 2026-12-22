//! Imported files. Each file is stored once, named by the SHA-256 of its content.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::clock::now_ms;
use crate::error::{Error, Result};

pub const MIME_TYPES: [&str; 7] = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/svg+xml",
    "image/avif",
];

#[derive(Debug, Clone, Serialize)]
pub struct Asset {
    pub hash: String,
    pub mime: String,
    pub name: String,
    pub bytes: i64,
}

/// Whether this is a SHA-256 as this app writes it, and so safe as a file name.
pub fn is_hash(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Where the file with this hash is kept. The hash must come from the database.
pub fn path_for(root: &Path, hash: &str) -> PathBuf {
    root.join(&hash[..2]).join(hash)
}

pub fn import(
    conn: &Connection,
    root: &Path,
    name: &str,
    mime: &str,
    data: &[u8],
) -> Result<Asset> {
    // Checked first, so that a refused file leaves nothing behind.
    check(name, mime, data)?;
    store(root, data)?;
    register(conn, name, mime, data)
}

/// Refuses files that a page can't show.
fn check(name: &str, mime: &str, data: &[u8]) -> Result<()> {
    if !MIME_TYPES.contains(&mime) {
        return Err(Error::Invalid(format!(
            "InkFlow can't import {name} yet. PDFs and images work."
        )));
    }
    if data.is_empty() {
        return Err(Error::Invalid(format!("{name} is empty.")));
    }
    Ok(())
}

/// Remembers a file whose content is kept somewhere else than in the asset folder.
pub fn register(conn: &Connection, name: &str, mime: &str, data: &[u8]) -> Result<Asset> {
    check(name, mime, data)?;
    let hash = hash_of(data);
    conn.execute(
        "INSERT OR IGNORE INTO asset (hash, mime, name, bytes, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![hash, mime, name, data.len() as i64, now_ms()],
    )?;
    get(conn, &hash)
}

fn hash_of(data: &[u8]) -> String {
    let digest = Sha256::digest(data);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Puts a file in the asset folder and returns its hash.
pub fn store(root: &Path, data: &[u8]) -> Result<String> {
    let hash = hash_of(data);
    let path = path_for(root, &hash);
    if !path.exists() {
        let dir = path.parent().unwrap_or(root);
        fs::create_dir_all(dir)?;
        // Write to a temporary name first so a crash can't leave half a file behind.
        let temp = dir.join(format!("{hash}.{}.part", uuid::Uuid::now_v7()));
        let mut file = fs::File::create(&temp)?;
        file.write_all(data)?;
        file.sync_all()?;
        fs::rename(&temp, &path)?;
    }
    Ok(hash)
}

pub fn get(conn: &Connection, hash: &str) -> Result<Asset> {
    conn.query_row(
        "SELECT hash, mime, name, bytes FROM asset WHERE hash = ?1",
        [hash],
        |r| {
            Ok(Asset {
                hash: r.get(0)?,
                mime: r.get(1)?,
                name: r.get(2)?,
                bytes: r.get(3)?,
            })
        },
    )
    .optional()?
    .ok_or(Error::NotFound)
}

/// Where a known asset lives on disk. Looking the hash up first means a made-up
/// name can never point outside the asset folder.
pub fn locate(conn: &Connection, root: &Path, hash: &str) -> Result<(Asset, PathBuf)> {
    let asset = get(conn, hash)?;
    let path = path_for(root, &asset.hash);
    path.exists()
        .then_some((asset, path))
        .ok_or(Error::NotFound)
}

pub fn set_text(conn: &mut Connection, hash: &str, pages: &[(u32, String)]) -> Result<()> {
    get(conn, hash)?;
    let tx = conn.transaction()?;
    for (index, text) in pages {
        tx.prepare_cached(
            "INSERT INTO asset_text (hash, page_index, text) VALUES (?1, ?2, ?3)
             ON CONFLICT (hash, page_index) DO UPDATE SET text = ?3",
        )?
        .execute(params![hash, index, text])?;
    }
    tx.execute("UPDATE asset SET text_synced = 0 WHERE hash = ?1", [hash])?;
    tx.commit()?;
    Ok(())
}

pub fn text(conn: &Connection, hash: &str) -> Result<Vec<(u32, String)>> {
    let rows = conn
        .prepare_cached(
            "SELECT page_index, text FROM asset_text WHERE hash = ?1 ORDER BY page_index",
        )?
        .query_map([hash], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Part of a file, for answering HTTP-style requests from the UI.
pub struct Slice {
    pub mime: String,
    pub data: Vec<u8>,
    pub total: u64,
    /// First and last byte when only part of the file was asked for.
    pub range: Option<(u64, u64)>,
}

/// Reads an asset, honoring a `Range: bytes=a-b` header so that large PDFs never have
/// to be held in memory whole.
pub fn read(asset: &Asset, path: &Path, range: Option<&str>) -> Result<Slice> {
    use std::io::{Read, Seek, SeekFrom};
    let mut file = fs::File::open(path)?;
    let total = file.metadata()?.len();
    let range = range.and_then(|r| parse_range(r, total));
    let (start, length) = match range {
        Some((first, last)) => (first, last - first + 1),
        None => (0, total),
    };
    let mut data = Vec::with_capacity(length as usize);
    file.seek(SeekFrom::Start(start))?;
    file.take(length).read_to_end(&mut data)?;
    Ok(Slice {
        mime: asset.mime.clone(),
        data,
        total,
        range,
    })
}

fn parse_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let (first, last) = header.trim().strip_prefix("bytes=")?.split_once('-')?;
    let end = total.checked_sub(1)?;
    let (first, last) = match (first.parse::<u64>(), last.parse::<u64>()) {
        (Ok(first), Ok(last)) => (first, last.min(end)),
        (Ok(first), Err(_)) if last.is_empty() => (first, end),
        (Err(_), Ok(suffix)) if first.is_empty() => (total.saturating_sub(suffix), end),
        _ => return None,
    };
    (first <= last).then_some((first, last))
}

#[cfg(test)]
mod tests {
    use super::parse_range;

    #[test]
    fn ranges_are_clamped_to_the_file() {
        assert_eq!(parse_range("bytes=0-9", 100), Some((0, 9)));
        assert_eq!(parse_range("bytes=90-", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=-10", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=50-900", 100), Some((50, 99)));
        assert_eq!(parse_range("bytes=100-", 100), None);
        assert_eq!(parse_range("bytes=5-2", 100), None);
        assert_eq!(parse_range("bytes=0-", 0), None);
    }
}
