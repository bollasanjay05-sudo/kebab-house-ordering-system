# Kebab & Sushi House — Dzirciema ordering system
Existing Cloudflare Worker `kebab-house-dzirciema` and D1 binding `DB`. The current release uses the six photographed menus supplied on 30 December 2026. Preserve the existing URL and QR codes. Staff use English; customer UI supports Latvian, Russian and English.
 
## Closing checklist and opening/closing controls (30 December update)
- Combined cashier/manager view has **Open orders / Close orders**. Closing immediately rejects new order submissions and table reservations server-side; customers can browse, and existing orders remain viewable, payable and fulfillable. Opening resumes new ordering. State persists in D1 across devices; stale changes rejected. Customer page refreshes its status automatically. The switch is manual (it does not close automatically at the reminder time).
- All staff stations show shared closing checklist. Garbage box outside every Monday, general cleaning every Sunday, oil change every four local calendar days after actual completion. Configure the closing time and lead minutes in cashier/manager view; the reminder window uses Europe/Riga and defaults to a 30-minute lead. Enter the first actual oil-change due date once. Nothing is fabricated or pre-marked completed.
- The checklist popup appears on an open staff dashboard before closing, if a task is due. Done advances recurrence; Not done is recorded and remains overdue if missed. Acknowledgment dismisses the modal on that device for that closing window without marking tasks completed. Dashboards must remain open and connected; no native push notifications when a device/browser is closed.
 
## Release changes
- Complete photographed catalogue, stable historical item IDs, sizes and prices, customer-only WebP menu images. Representative menu photos and illustrations are identified. Alcohol, energy drinks and informational no-fries option are counter-only; the server rejects digital orders/edits containing them. Extras are line items; note which dish they apply to, and confirm with cashier.
- Customer: menu, cart, 20-minute shared table claim, order number, pay-at-counter, manual WhatsApp confirmation, optional loyalty, privacy/storage/order-terms dialogues. No advertising or analytics trackers are included. Optional proximity reminders run on the device only.
- Combined cashier/manager `/staff?view=cashier`, kitchen `/staff?view=kitchen`; legacy `/staff?view=manager` shows the exact same combined cashier/manager view. The cashier/manager retains pickup bells, cash/card payment controls, order editing, inventory, reminders, table release and opening/closing controls. Existing staff credential works across stations. The owner is an independent server-enforced role. Staff cash/card totals reflect payments confirmed in this system, not all POS sales.
- Manager can revise unpaid items/quantity, retain existing line prices, and enter a reason recorded in the edit log. Paid orders cannot be silently repriced; manager can update kitchen instructions, audit the reason, and record any monetary correction in the existing fiscal POS. Kitchen and manager can maintain manual quantities by stock name/unit. Recipe-based inventory decrement is not implemented.
- `/owner`: dedicated password, monthly cash/card/total reports, bestselling items, CSV (paid transactions), monthly bars, and owner-only archive of completed orders from staff history. Archives retain payment records and financial totals; archive reasons are retained. Reports show data from the web ordering system only. Export capped at 5,000 orders per selected month and on-screen history at newest 500; these bounds are surfaced. Review accounting requirements and retention with venue owner.
- Security: server-validated item/size/quantity/prices, payment snapshot checks against concurrent edits, strict role-specific signed Secure/HttpOnly/SameSite cookies, login throttling, bounded JSON, same-origin POSTs, hashed-IP public mutation throttling, no-store private responses, restrictive browser security headers, server-only Cloudflare secrets. No software is unhackable; review access, backups, logs, owner-approved retention and privacy, platform limits, and rotate credentials before opening beyond current staff. Do not share owner credentials with staff.
 
## Local validation
```sh
npm run build
npm test
npm run validate
```
`web/menu-images.json` contains the optimized image map. Optional individual WebP files in `web/menu-images/` override corresponding bundled assets. No credentials in the repository. Local preview only uses test secrets in environment variables; never use the live database for tests.
 
## Production rollout — do in this order
1. Confirm this release's source branch and the live Worker, its bindings, and existing deployed revision. Do not replace/clear the D1 database. Create a D1 export/Time Travel bookmark as appropriate; verify the existing 0000–0004 schema and production record counts. 
2. Apply **only** the new additive, replay-safe migrations `drizzle/0005_management.sql`, `drizzle/0006_closing_tasks.sql`, and `drizzle/0007_order_gate.sql` (in order) to the existing database. They create stock, audit, archive, request-throttle, paid-note, closing checklist and order-gate tables/index/trigger. The old Worker remains compatible. If using Wrangler migrations, verify which migrations were previously registered; if uncertain execute those three files explicitly. Never blindly replay 0004 ALTER TABLE statements.
3. In Worker settings add encrypted secret `OWNER_PASSWORD` (minimum 20 characters, different from staff password; choose/save securely). Keep `STAFF_PASSWORD` and `SESSION_SECRET` unchanged unless planned staff re-login and replace credentials through the secret store. Do not enter secrets in Git or chat.
4. Deploy the tested source/build to existing Worker through Git integration. Refresh staff tablets after deployment; stale staff tabs cannot confirm unpaid payments without the new expected-price snapshot. Confirm the new version is active, guest menu/menu-image routes work, unauthenticated staff and owner routes denied, authorized owner can access report, and existing order history remains. Use a disposable local or staging database for destructive/charged-order tests only.
5. The branch manager must approve photographed menu prices, supplied illustrations, allergens, age-controlled counter sales, business identity, terms and data-retention/privacy notice before relying on this publicly. Brand published terms identify the Dzirciema branch as SIA Dzirciema kebabs (50203444791); branch operator should confirm controller details. No physical POS integration, auto-WhatsApp or fiscal receipt issuance has been added. Reconcile all sales/refunds and taxes using actual POS. Do not test payments or send WhatsApp messages on production without separate approval.
 
Official references for branch review:
- https://www.kebabhouse.lv/noteikumi
- https://www.kebabhouse.lv/privatuma-politika
- https://www.dvi.gov.lv/lv/jaunums/dviskaidro-kadas-kludas-visbiezak-tiek-pielautas-sikdatnu-baneros
- https://likumi.lv/ta/id/88009
- https://likumi.lv/ta/id/324249-gramatvedibas-likums
