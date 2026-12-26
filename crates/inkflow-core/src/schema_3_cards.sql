-- Flashcards. The scheduling fields belong to FSRS and are always written together.
CREATE TABLE card (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  -- The text box or PDF page it was made from, if any.
  object_id TEXT,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  due INTEGER NOT NULL DEFAULT 0,
  -- 0 new, 1 learning, 2 in review, 3 relearning.
  state INTEGER NOT NULL DEFAULT 0,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  last_review INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  clocks TEXT NOT NULL DEFAULT '{}',
  dirty INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX card_by_page ON card (page_id);
CREATE INDEX card_by_due ON card (due) WHERE deleted_at IS NULL;

CREATE TABLE review_log (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,
  -- 1 again, 2 hard, 3 good, 4 easy.
  rating INTEGER NOT NULL,
  -- The card's state before this review, for counting what was remembered.
  state INTEGER NOT NULL,
  reviewed_at INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL,
  -- The scheduling fields before this review, so that it can be undone.
  before TEXT NOT NULL
) STRICT;
CREATE INDEX review_log_by_card ON review_log (card_id, id);
CREATE INDEX review_log_by_time ON review_log (reviewed_at);

-- Pages that can be opened, with where they are.
CREATE VIEW live_page AS
  SELECT p.id, p.title, p.section_id, s.name AS section, s.color, n.id AS notebook_id, n.name AS notebook
  FROM page p
  JOIN section s ON s.id = p.section_id AND s.deleted_at IS NULL
  JOIN notebook n ON n.id = s.notebook_id AND n.deleted_at IS NULL
  WHERE p.deleted_at IS NULL;
