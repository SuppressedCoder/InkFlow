-- Questions to Claude. A page can have several chats; the newest one is shown.
CREATE TABLE chat (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  -- A summary that stands in for every message up to `recap_through`.
  recap TEXT NOT NULL DEFAULT '',
  recap_through TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX chat_by_page ON chat (page_id, created_at);

-- Ids are UUIDv7, so sorting by id is sorting by time.
CREATE TABLE chat_message (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX chat_message_by_chat ON chat_message (chat_id, id);

-- What each request to Claude cost, in millionths of a dollar.
CREATE TABLE ai_usage (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  model TEXT NOT NULL,
  cost INTEGER NOT NULL
) STRICT;
CREATE INDEX ai_usage_by_time ON ai_usage (at);
