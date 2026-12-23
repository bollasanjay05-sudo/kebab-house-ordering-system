# Kebab House · Dzirciema table ordering

Portable test version for your own GitHub repository and Cloudflare Workers account. Uses Cloudflare D1 for shared orders, table reservations, availability and loyalty. No ChatGPT or OpenAI identity headers are used.

## Features
- Customer page `/`: LV / RU / EN with sizes, cart, order number and 20-minute shared table claim.
- Staff page `/staff`: separate password login; staff receive canonical English menu items. Confirm cash/card in the old POS before marking paid. Customer page shows confirmation after staff click.
- Sold-out switches and loyalty stamps. Local opt-in nearby reminder works only while the page is open.
- WhatsApp opens a prefilled TEST ORDER to the branch number; the customer must tap Send. No WhatsApp Business API, automatic background marketing or fiscal printer connection.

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

This is not ready for uncontrolled public restaurant use: sample menu prices/options/allergens and table count must be verified, loyalty terms agreed, public abuse prevention (e.g. table-specific signed QR tokens and throttling), retention/privacy and deletion/cancellation/fulfillment workflow added, and POS/fiscal reporting tested. No existing demo orders or customer data were exported. Keep the WhatsApp draft marked TEST until business approval. Actual business messages require an authorized WhatsApp Business integration. Existing POS remains the record of cash and card sales.
