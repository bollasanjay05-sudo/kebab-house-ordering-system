-- Additive, replay-safe management tables; no existing order or payment record is deleted.
CREATE TABLE IF NOT EXISTS stock_inventory (
 name TEXT PRIMARY KEY COLLATE NOCASE,
 quantity REAL NOT NULL CHECK(quantity>=0 AND quantity<=1000000),
 unit TEXT NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS order_edits (
 id TEXT PRIMARY KEY,
 ref TEXT NOT NULL REFERENCES table_orders(ref),
 reason TEXT NOT NULL,
 old_items TEXT NOT NULL, new_items TEXT NOT NULL,
 old_notes TEXT NOT NULL, new_notes TEXT NOT NULL,
 old_total INTEGER NOT NULL, new_total INTEGER NOT NULL,
 edited_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS apply_pending_order_edit
 AFTER INSERT ON order_edits
 BEGIN
 UPDATE table_orders SET items=NEW.new_items, notes=NEW.new_notes, total=NEW.new_total
 WHERE ref=NEW.ref AND status='pending' AND total=NEW.old_total AND items=NEW.old_items AND notes=NEW.old_notes;
 END;
CREATE TABLE IF NOT EXISTS order_archives (
 ref TEXT PRIMARY KEY REFERENCES table_orders(ref),
 reason TEXT NOT NULL,
 archived_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_accepted_at ON table_orders(accepted_at,payment_method);

CREATE TABLE IF NOT EXISTS customer_request_limits (
 bucket TEXT NOT NULL, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL,
 PRIMARY KEY(bucket,window_start)
);
CREATE TABLE IF NOT EXISTS paid_order_notes (
 id TEXT PRIMARY KEY, ref TEXT NOT NULL REFERENCES table_orders(ref),
 reason TEXT NOT NULL, old_notes TEXT NOT NULL, new_notes TEXT NOT NULL, edited_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS apply_paid_order_note
 AFTER INSERT ON paid_order_notes
 BEGIN
 UPDATE table_orders SET notes=NEW.new_notes
 WHERE ref=NEW.ref AND status='accepted' AND kitchen_state!='done' AND notes=NEW.old_notes;
 END;
