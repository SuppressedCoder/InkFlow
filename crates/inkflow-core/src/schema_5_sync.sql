-- Bookkeeping for sync. History only ever grows, so it needs no clocks per field: a
-- review goes from done to undone, and time spent goes up.
ALTER TABLE review_log ADD COLUMN undone INTEGER NOT NULL DEFAULT 0;
ALTER TABLE review_log ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quiz_result ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;
ALTER TABLE study_time ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;
-- Whether the text read out of a file has been sent. `asset.remote_status` says the same
-- of the file: `local`, or `synced` once it is stored online.
ALTER TABLE asset ADD COLUMN text_synced INTEGER NOT NULL DEFAULT 0;

-- Page changes this device has sent, so that it can skip them when they come back.
CREATE TABLE sync_sent (
  id TEXT PRIMARY KEY
) STRICT;

-- Pages that show a PDF whose text has not arrived yet, so search can't find it there.
CREATE TABLE sync_wants_text (
  page_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (page_id, hash)
) STRICT;
