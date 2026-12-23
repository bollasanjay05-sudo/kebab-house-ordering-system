CREATE TABLE IF NOT EXISTS loyalty_cards (code TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS loyalty_stamps (receipt_ref TEXT PRIMARY KEY, card_code TEXT NOT NULL REFERENCES loyalty_cards(code), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
