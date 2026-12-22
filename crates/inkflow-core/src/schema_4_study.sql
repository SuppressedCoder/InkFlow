CREATE TABLE quiz (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  title TEXT NOT NULL,
  -- A list of `Question`s, as `src/lib/ipc.ts` describes them.
  questions TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  clocks TEXT NOT NULL DEFAULT '{}',
  dirty INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX quiz_by_page ON quiz (page_id);

CREATE TABLE quiz_result (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  -- Whether each question was answered right, in order.
  answers TEXT NOT NULL,
  correct INTEGER NOT NULL,
  total INTEGER NOT NULL,
  taken_at INTEGER NOT NULL
) STRICT;
CREATE INDEX quiz_result_by_quiz ON quiz_result (quiz_id, id);

-- Time with a page open and in use, per day on the calendar of the device.
CREATE TABLE study_time (
  day TEXT NOT NULL,
  page_id TEXT NOT NULL,
  device TEXT NOT NULL,
  ms INTEGER NOT NULL,
  PRIMARY KEY (day, page_id, device)
) STRICT;
