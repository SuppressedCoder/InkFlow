//! One copy of the database per day, keeping the newest seven.

use std::fs;
use std::path::Path;

use rusqlite::{Connection, OpenFlags};

use crate::clock::now_ms;
use crate::error::Result;

const KEEP: usize = 7;
const DAY_MS: i64 = 86_400_000;

/// Uses its own connection so that a large copy never holds up the app.
pub fn run_daily(root: &Path) -> Result<bool> {
    backup_for_day(root, now_ms() / DAY_MS)
}

fn backup_for_day(root: &Path, day: i64) -> Result<bool> {
    let dir = root.join("backups");
    fs::create_dir_all(&dir)?;
    let target = dir.join(format!("inkflow-{day:06}.db"));
    if target.exists() {
        return Ok(false);
    }
    let temp = dir.join("in-progress.db");
    if temp.exists() {
        fs::remove_file(&temp)?;
    }
    let conn = Connection::open_with_flags(
        root.join("inkflow.db"),
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.execute("VACUUM INTO ?1", [temp.to_string_lossy()])?;
    fs::rename(&temp, &target)?;

    let mut copies = fs::read_dir(&dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("inkflow-") && n.ends_with(".db"))
        })
        .collect::<Vec<_>>();
    copies.sort();
    for old in copies.iter().rev().skip(KEEP) {
        fs::remove_file(old)?;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_one_copy_a_day_and_only_the_newest_seven() {
        let dir = tempfile::tempdir().unwrap();
        crate::Core::open(dir.path()).unwrap();
        for day in 1..=9 {
            assert!(backup_for_day(dir.path(), day).unwrap());
        }
        assert!(!backup_for_day(dir.path(), 9).unwrap());
        let copies = fs::read_dir(dir.path().join("backups")).unwrap().count();
        assert_eq!(copies, KEEP);
        assert!(dir.path().join("backups/inkflow-000009.db").exists());
        assert!(!dir.path().join("backups/inkflow-000002.db").exists());
    }
}
