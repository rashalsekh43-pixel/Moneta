# Moneta

Moneta uses Cloudflare Pages Functions and D1. Use Node 24 and npm.

## Local development

Run `npm ci`, `npm run d1:apply:local`, then `npm run dev -- --port 8790`.
Open http://localhost:8790. Use localhost or HTTPS for the secure session cookie.
A static server alone cannot register or authenticate users. The dev command builds
the web assets once. Run `npm run build` again after editing the frontend.

Run `npm test` for unit tests. With local Pages running, use
`MONETA_TEST_PORT=8790 npm test` to include the HTTP suite. It creates and
deletes temporary users in local D1.

## Deployment

Use the repository root as the Pages project root, `npm run build` as the build
command and `dist` as the output directory. Keep the existing D1 database bound
as `DB`. Check the target and back it up before applying pending migrations via
`npm run d1:apply:remote` in the authorized Cloudflare environment. Apply them
before deploying. Do not recreate the database. Migration 0003 adds the plans
table and an index. The preview environment binds DB to moneta-preview. Apply future preview migrations with `npx wrangler d1 migrations apply moneta-preview --remote --env preview`.

Monthly expenses are ledger entries. Opening a signed-in workspace or updating
a plan posts due entries through today in UTC. Dates clamp to month end and
return to the original day when possible. Stopping a schedule keeps past
entries. Savings balances are manually tracked. JSON import and export cover
transactions, budgets and settings only. Plans stay in D1.

## Android Capacitor host

The repository contains the web client and Pages backend. For an existing
Capacitor host use `dist` as the web directory and build with
`MONETA_API_ORIGIN=https://your-pages-domain.example npm run build` using your
actual deployed HTTPS origin. Copy the output into the host and sync Android.
Use Capacitor's native CapacitorHttp bridge with cookie support, and install
matching versions of the free Filesystem and Share plugins for native exports.
The browser uses same-origin requests. The native build does not put session
tokens in JavaScript storage. Verify cookie persistence, logout, safe areas
and file sharing on the target Android version before release.

## AI Assistant

The preview and production Pages environments use Workers AI. Local development
uses a labeled calculated summary without making a remote inference request.
Apply migration 0004 on new or existing databases. It preserves existing
conversation and rate-limit tables. The assistant shows active conversations
and loads the latest 200 messages in a selected thread.

Sending a question shares it, up to four recent message excerpts and a financial
summary with Cloudflare Workers AI. Names, email addresses, transaction titles,
notes and goal names are excluded from the summary. Avoid including sensitive
information in questions. Chat history stays in D1 until the conversation or
account is deleted. Clearing transactions and budgets does not delete chats.

Each account can send eight messages per minute. Each database allows up to
50 AI calls per UTC day, then uses the calculated summary. Model responses are
limited to 240 tokens. These limits constrain Moneta usage. Cloudflare's free
allowance is shared with other workloads on the account.
