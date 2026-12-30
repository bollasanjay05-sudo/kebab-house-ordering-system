CREATE TABLE IF NOT EXISTS closing_reminder_config (
 id INTEGER PRIMARY KEY CHECK(id=1),
 close_time TEXT,
 lead_minutes INTEGER NOT NULL DEFAULT 30 CHECK(lead_minutes BETWEEN 5 AND 180),
 revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO closing_reminder_config(id) VALUES(1);
CREATE TABLE IF NOT EXISTS closing_task_state (
 task_id TEXT PRIMARY KEY CHECK(task_id IN ('garbage','oil','cleaning')),
 next_due TEXT,
 last_done_date TEXT,
 last_attempt_date TEXT,
 last_attempt_status TEXT CHECK(last_attempt_status IN ('done','not_done')),
 revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS closing_task_events (
 event_id TEXT PRIMARY KEY,
 task_id TEXT NOT NULL REFERENCES closing_task_state(task_id),
 expected_revision INTEGER NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('done','not_done','schedule')),
 due_before TEXT,
 due_after TEXT,
 local_date TEXT NOT NULL,
 happened_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS closing_event_apply
 AFTER INSERT ON closing_task_events
 BEGIN
 UPDATE closing_task_state SET next_due=NEW.due_after,
 last_done_date=CASE WHEN NEW.action='done' THEN NEW.local_date ELSE last_done_date END,
 last_attempt_date=CASE WHEN NEW.action IN ('done','not_done') THEN NEW.local_date ELSE last_attempt_date END,
 last_attempt_status=CASE WHEN NEW.action IN ('done','not_done') THEN NEW.action ELSE last_attempt_status END,
 revision=revision+1
 WHERE task_id=NEW.task_id AND revision=NEW.expected_revision;
 END;
