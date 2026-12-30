CREATE TABLE IF NOT EXISTS recipe_versions (
 item_id INTEGER NOT NULL,
 size TEXT NOT NULL,
 revision INTEGER NOT NULL,
 components TEXT NOT NULL CHECK(json_valid(components) AND json_type(components)='array'),
 edited_at INTEGER NOT NULL,
 PRIMARY KEY(item_id,size,revision)
);
CREATE TABLE IF NOT EXISTS recipe_current (
 item_id INTEGER NOT NULL,
 size TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(item_id,size),
 FOREIGN KEY(item_id,size,revision) REFERENCES recipe_versions(item_id,size,revision)
);
CREATE TABLE IF NOT EXISTS recipe_order_runs (
 order_ref TEXT PRIMARY KEY REFERENCES table_orders(ref),
 paid_at INTEGER NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
);
CREATE TABLE IF NOT EXISTS recipe_stock_movements (
 order_ref TEXT NOT NULL REFERENCES recipe_order_runs(order_ref),
 ingredient TEXT NOT NULL COLLATE NOCASE,
 unit TEXT NOT NULL,
 required_milli INTEGER NOT NULL CHECK(required_milli>0),
 quantity_before REAL,
 applied INTEGER NOT NULL CHECK(applied IN (0,1)),
 reason TEXT CHECK(reason IN ('insufficient','unit_mismatch','missing_stock')),
 PRIMARY KEY(order_ref,ingredient,unit)
);
CREATE TABLE IF NOT EXISTS recipe_reconciliations (
 order_ref TEXT PRIMARY KEY REFERENCES recipe_order_runs(order_ref),
 reason TEXT NOT NULL,
 reconciled_at INTEGER NOT NULL
);
-- Append-only recipe history; a version insert moves the active pointer atomically.
CREATE TRIGGER IF NOT EXISTS recipe_activate_version AFTER INSERT ON recipe_versions
 BEGIN
 INSERT INTO recipe_current(item_id,size,revision) VALUES(NEW.item_id,NEW.size,NEW.revision)
 ON CONFLICT(item_id,size) DO UPDATE SET revision=excluded.revision
 WHERE recipe_current.revision<excluded.revision;
 END;
-- Fired in the same SQLite statement/transaction as payment confirmation.
-- No pending or historical rows are touched; repeated payment confirmations do not re-trigger.
CREATE TRIGGER IF NOT EXISTS recipe_deduct_on_payment
 AFTER UPDATE OF status ON table_orders
 WHEN OLD.status='pending' AND NEW.status='accepted' AND NEW.payment_method IN ('cash','card')
 BEGIN
 INSERT INTO recipe_order_runs(order_ref,paid_at,snapshot)
 SELECT NEW.ref,NEW.accepted_at,COALESCE(json_group_array(json_object(
 'id',json_extract(j.value,'$.id'),'name',json_extract(j.value,'$.name'),
 'size',json_extract(j.value,'$.size'),'qty',json_extract(j.value,'$.qty'),
 'revision',v.revision,'components',json(v.components))),'[]')
 FROM json_each(NEW.items) j
 LEFT JOIN recipe_current c ON c.item_id=json_extract(j.value,'$.id') AND c.size=json_extract(j.value,'$.size')
 LEFT JOIN recipe_versions v ON v.item_id=c.item_id AND v.size=c.size AND v.revision=c.revision;
 INSERT INTO recipe_stock_movements(order_ref,ingredient,unit,required_milli,quantity_before,applied,reason)
 SELECT NEW.ref,r.ingredient,r.unit,r.required,s.quantity,
 CASE WHEN s.name IS NOT NULL AND s.unit=r.unit AND s.quantity+0.000000001>=r.required/1000.0 THEN 1 ELSE 0 END,
 CASE WHEN s.name IS NULL THEN 'missing_stock' WHEN s.unit<>r.unit THEN 'unit_mismatch'
 WHEN s.quantity+0.000000001<r.required/1000.0 THEN 'insufficient' ELSE NULL END
 FROM (
 SELECT json_extract(k.value,'$.name') AS ingredient,json_extract(k.value,'$.unit') AS unit,
 SUM(json_extract(k.value,'$.milli')*json_extract(j.value,'$.qty')) AS required
 FROM recipe_order_runs run,json_each(run.snapshot) j,json_each(json_extract(j.value,'$.components')) k
 WHERE run.order_ref=NEW.ref GROUP BY json_extract(k.value,'$.name') COLLATE NOCASE,json_extract(k.value,'$.unit')
 ) r LEFT JOIN stock_inventory s ON s.name=r.ingredient;
 UPDATE stock_inventory SET quantity=MAX(0,ROUND(quantity-(
 SELECT SUM(required_milli)/1000.0 FROM recipe_stock_movements m
 WHERE m.order_ref=NEW.ref AND m.ingredient=stock_inventory.name COLLATE NOCASE AND m.unit=stock_inventory.unit AND m.applied=1
 ),6)), updated_at=MAX(updated_at+1,NEW.accepted_at)
 WHERE EXISTS (SELECT 1 FROM recipe_stock_movements m WHERE m.order_ref=NEW.ref AND m.ingredient=stock_inventory.name COLLATE NOCASE AND m.unit=stock_inventory.unit AND m.applied=1);
 END;
CREATE INDEX IF NOT EXISTS idx_recipe_movements_failed ON recipe_stock_movements(applied,order_ref);
CREATE INDEX IF NOT EXISTS idx_recipe_runs_paid ON recipe_order_runs(paid_at);
