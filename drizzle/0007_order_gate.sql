-- A single durable branch-level switch; existing service starts open.
CREATE TABLE IF NOT EXISTS order_gate (
 id INTEGER PRIMARY KEY CHECK(id=1),
 is_open INTEGER NOT NULL CHECK(is_open IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO order_gate(id,is_open,revision,updated_at) VALUES(1,1,0,0);
