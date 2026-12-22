-- Structure tables. `clocks` maps each field name to the hybrid logical clock of its
-- last write, so sync can resolve conflicts per field. `dirty` marks unsynced rows.
CREATE TABLE notebook (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'slate',
  icon TEXT,
  sort_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  clocks TEXT NOT NULL DEFAULT '{}',
  dirty INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE section_group (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL,
  parent_group_id TEXT,
  name TEXT NOT NULL DEFAULT '',
  sort_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  clocks TEXT NOT NULL DEFAULT '{}',
  dirty INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE section (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL,
  group_id TEXT,
  name TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'slate',
  sort_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  clocks TEXT NOT NULL DEFAULT '{}',
  dirty INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE page (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL,
  parent_page_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT 'blank',
  paper_size TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  sort_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  clocks TEXT NOT NULL DEFAULT '{}',
  dirty INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX page_by_section ON page (section_id);

-- Page content: one Yjs document per page, stored as a compacted state plus a log.
CREATE TABLE page_doc (
  page_id TEXT PRIMARY KEY,
  ydoc_state BLOB NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE page_update (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT NOT NULL,
  "update" BLOB NOT NULL,
  origin_device TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  synced INTEGER NOT NULL DEFAULT 0,
  folded INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX page_update_by_page ON page_update (page_id, id);

CREATE TABLE page_visit (
  page_id TEXT PRIMARY KEY,
  visited_at INTEGER NOT NULL
) STRICT;

-- Imported files, named by the SHA-256 of their content.
CREATE TABLE asset (
  hash TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  remote_status TEXT NOT NULL DEFAULT 'local'
) STRICT;

CREATE TABLE asset_text (
  hash TEXT NOT NULL,
  page_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (hash, page_index)
) STRICT;

-- `search_doc` gives each searchable object a stable rowid in the FTS5 table.
CREATE TABLE search_doc (
  id INTEGER PRIMARY KEY,
  page_id TEXT NOT NULL,
  object_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  UNIQUE (page_id, object_id)
) STRICT;
CREATE VIRTUAL TABLE search_index USING fts5(
  text, tokenize = "unicode61 remove_diacritics 2", prefix = '2 3'
);

CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
