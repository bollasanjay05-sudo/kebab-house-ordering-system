# Kebab House · Dzirciema table ordering

**Deployed:** https://kebab-house-dzirciema.bollasanjay05.workers.dev/  
**Cashier:** /staff?view=cashier  
**Kitchen:** /staff?view=kitchen

Payment → kitchen accepts → marks ready → cashier collects. Enable sound separately on both stations and keep both visible in separate windows or devices. Staff can free a table early. Guest status refreshes as it progresses. The shared database prevents double table claims; nine automated tests cover 20 concurrent guests and duplicate prevention.

## WhatsApp confirmation setup

Configure the authorized restaurant WhatsApp Business Platform number, with a production access token and an approved utility template with one positional parameter (order reference) in Latvian, Russian and English. Add these values in Cloudflare Worker runtime **Secrets**, never in GitHub or the frontend:

- WA_PHONE_NUMBER_ID: business phone number ID, not telephone number
- WA_ACCESS_TOKEN: production token with whatsapp_business_messaging permission
- WA_GRAPH_VERSION: supported Graph API version, e.g. v27.0
- WA_CONFIRM_TEMPLATE: approved template name, e.g. order_confirmed

The customer checkbox/number input appears only when configuration is present; customer must opt in. Payment automatically claims and submits one template message per order. Failed or missing configuration is shown; uncertain delivery is not blindly retried. API submission is not proof of delivery. The template is not yet approved/connected.

Migration 0004 was applied to the live D1 database using the dashboard console. For this existing database, do not replay 0004 manually; future schema changes must use new migrations. For a fresh database apply all migrations.


Standalone restaurant ordering application on GitHub and Cloudflare Workers. Uses Cloudflare D1 for shared orders, table reservations, availability and loyalty. No ChatGPT or OpenAI identity headers are used.

## Features
- Customer page `/`: LV / RU / EN with sizes, cart, order number and 20-minute shared table claim.
- Staff page `/staff`: separate password login; staff receive canonical English menu items. Confirm cash/card in the old POS before marking paid. Customer page shows confirmation after staff click.
- Sold-out switches and loyalty stamps. Local opt-in nearby reminder works only while the page is open.
- WhatsApp opens a prefilled order to the branch number; the customer must tap Send. Payment confirmations have a Business API integration requiring authorized credentials and approved templates. No automatic background marketing or fiscal printer connection.

## 1. GitHub (private)
Install Node.js 24 LTS and Git. Unzip the project, create an **empty private** repo in your GitHub account called `kebab-house-dzirciema`. From this folder, run:

```
npm run build
npm test
npm run validate
git init -b main
git add .
git commit -m "Initial portable Kebab House ordering app"
git remote add origin https://github.com/YOUR-USERNAME/kebab-house-dzirciema.git
git push -u origin main
```

Sign in to GitHub when prompted. The included GitHub Actions workflow runs tests, rather than automatically publishing the app. Do not select GitHub Pages: it is static-only and unsuitable for this commercial ordering workflow.

## 2. First deployment to your Cloudflare account (test only)
Open a terminal in this repository. Run:

```
npx wrangler@4 login
npx wrangler@4 d1 create kebab-house-dzirciema --jurisdiction eu
```

Use the newly returned database ID in the `database_id` field of `wrangler.jsonc`. If Wrangler offers to update the existing binding, ensure its name is `DB`, not another binding. Then apply the SQL migrations and test:

```
npx wrangler@4 d1 migrations apply DB --remote
npm run build
npm test
npm run validate
```

Generate two strong, independent random values with a password manager. Use at least 24 characters for the staff password and at least 32 characters for the session secret. Create a local file called `.dev.vars` (it is ignored by Git) with the following content, replacing both examples with your own values. Do not send real values in chat, commit them, or put them in the frontend.

```dotenv
STAFF_PASSWORD=REPLACE_WITH_STRONG_RANDOM_PASSWORD
SESSION_SECRET=REPLACE_WITH_AN_INDEPENDENT_32_CHARACTER_OR_LONGER_SECRET
```

Deploy code and secrets together:

```
npx wrangler@4 deploy --secrets-file .dev.vars
```

Cloudflare prints the assigned HTTPS URL. Open it for customers and add `/staff` for staff. Staff password is entered in the login form, not the URL. Rotating either binding invalidates current sessions. Login is rate-limited; sessions use Secure, HttpOnly, SameSite cookies and expire after eight hours. Sign out on shared devices. The app rejects spoofed ChatGPT identity headers. This simple pilot uses a shared staff credential; individual staff accounts/audit trail are recommended for production.

Update the GitHub repo with the new database ID (but **never** the secrets). For subsequent deployments use `npm run build` then `npx wrangler@4 deploy`. For automatic deploys from GitHub, connect the private repo to this same Worker in Cloudflare Workers Builds; build command `npm run build && npm test`, deploy command `npx wrangler@4 deploy`. Existing secrets are retained. Apply new D1 migrations deliberately before deployment.

Official docs: https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/ ; https://developers.cloudflare.com/workers/configuration/secrets/ ; https://developers.cloudflare.com/d1/reference/migrations/.

## 3. Test before printing QR codes
- Use two devices, table 1: the second sees that it is unavailable. Test expiry.
- Choose Russian or Latvian and place a TEST order without sending to WhatsApp. In staff mode verify English item names, amount and matching reference.
- Mark a **simulated** payment accepted only as a designated test; guest receives localized confirmation. Check stock toggling and loyalty stamp duplication.
- Confirm a visitor without the staff password cannot use the staff dashboard or change stock/payment.
- Scan links of form `https://YOUR-WORKER.workers.dev/?table=1` for each confirmed physical table. The user must reserve on the page.

Before opening this to unrestricted customer traffic: sample menu prices/options/allergens and table count must be verified, loyalty terms agreed, public abuse prevention (e.g. table-specific signed QR tokens and throttling), retention/privacy and deletion/cancellation/fulfillment workflow added, and POS/fiscal reporting tested. No existing demo orders or customer data were exported. Actual business pricing, table count and WhatsApp sender ownership require venue confirmation. Existing POS remains the record of cash and card sales.

### Additional pricing references (23 Dec 2026)

Only seven previously pending items were updated. The existing photographed menu prices, branch, table codes, and counter payment workflow remain unchanged.

| Item | Price | Source |
|---|---:|---|
| Chicken Caesar wrap | €9.50 | [Wolt, Kebab House Vaidavas](https://wolt.com/lv/lva/riga/restaurant/kebab-house-riga-vaidavas) |
| Crispy chicken wrap | €11.50 | [Wolt, Dzirciema](https://wolt.com/lv/lva/riga/restaurant/kebab-house-dzirciema-7a-riga) |
| Mega plate + two 1.5 L drinks | €32.00 | [Wolt, Dzirciema](https://wolt.com/lv/lva/riga/restaurant/kebab-house-dzirciema-7a-riga) |
| Kids' meal | €7.90 | [Wolt, Dzirciema](https://wolt.com/lv/lva/riga/restaurant/kebab-house-dzirciema-7a-riga) |
| Spring rolls | €5.00 | [Kebab House official menu](https://www.kebabhouse.lv/kebabs-riga-edienkarte) |
| Crodo Lemon Soda 0.33 L | €2.50 | [Bolt Food, Kebab House Dzirnavu](https://new-food.bolt.eu/lv-lv/3-riga/venue/378-kebab-house-dzirnavu/c/6192568757602413) |
| Lemonade 0.5 L | €1.90 | [Kebab House official menu](https://www.kebabhouse.lv/kebabs-riga-edienkarte) |

The two official-menu fallback items have no matching delivery-platform listing located. Cross-branch delivery prices can differ from the Dzirciema counter price. Staff should confirm serving availability and final prices before payment.

Tablet cashier and kitchen stations have an Active orders / Completed orders switch. Completed history is protected and loads in pages of 50 (refresh to update). Kitchen uses a repeating warning tone until all new paid tickets are accepted; reception uses a distinct two-strike pickup bell. Enable audio once on each station after loading.
