# Moneta

Money, made simple.

Moneta uses the existing Manrope, Lucide and Chart.js frontend, Cloudflare Pages Functions and D1. The Android project packages the same client with Capacitor 7 and Kotlin. There is no install prompt, service worker or remote WebView start URL.

## Opening Moneta

The root opens your dashboard. Signing in is optional in Profile. A first launch offers setup or sample data. Closing the sample workspace discards its changes. No local records are uploaded on sign-in. Review the merge dialog to copy them. The original ledger remains on this device.

A local profile belongs to the browser profile or Android installation. Use a separate browser profile on shared computers. IndexedDB stores a non-extractable Web Crypto key and an AES-GCM snapshot. A stale browser tab cannot commit over a newer revision. Android uses a separate Keystore-encrypted SQLite slot. Signing out clears the Android session slot, while the device and recovery slots remain. Clearing browser storage or uninstalling can erase those copies. Browser encryption cannot protect against injected same-origin code or someone using an unlocked profile.

Version 3 JSON backups include accounts, transfers, plans, history, trackers, budgets, transactions, available receipts and device preferences. Optional encryption uses PBKDF2-SHA256 with a random salt and AES-GCM. The backup password cannot be recovered. Import validates dates, money, references and IDs. Local Replace saves an encrypted recovery snapshot first. Local Merge preserves matching IDs and existing limits. Sign out to restore to the local workspace. Cloud imports only add missing financial records in one D1 batch. Receipts stay on the device. Existing cloud preferences and records win. Conflicting account names or foreign IDs can stop a merge. Check the preview carefully when currencies differ. No exchange rates are applied.

## Run locally

Use Node 24. Run these from the repository root.

```sh
npm ci
npm run d1:apply:local
npm run dev -- --port 8790
```

Open http://localhost:8790. Use localhost or HTTPS for the secure session cookie. A static server cannot authenticate users. Rebuild with `npm run build` after changing the client. The build combines workspace.js, planning.js, entry.js, device.js, backup.js and home.js inside script.js, loads the translation dictionaries and copies the chart, font, icon and OCR assets to dist.

Run `npm test` for unit and local SQLite migration tests. With local Pages running, use `MONETA_TEST_PORT=8790 npm test` to include the HTTP suite. It creates and deletes temporary accounts. The email test mocks delivery. Never point these tests at production.

The optional end-to-end scripts in qa use Python Playwright and Chromium at /usr/bin/chromium. Run python qa/browser.py and python qa/restore.py against the local Pages server on port 8790. Run npm run android:sync before python qa/offline.py. That test simulates the bridge and network denial. Keep the native device test checklist as a separate release gate.

## Upgrade Pages

Keep the existing DB binding and Pages environments. Use repository root, build command `npm run build` and output directory `dist`. Verify a restorable D1 backup before migration. Inspect pending migrations and run them against preview first. The preview database is moneta-preview. Check the binding before using `npx wrangler d1 migrations apply moneta-preview --remote --env preview`. After testing, an authorized operator can apply pending production migrations with `npm run d1:apply:remote` before deploying the matching Functions and frontend. Do not recreate the database or replay numbered migrations by hand.

- 0005 adds wallet IDs, payment methods and local time to existing transactions with empty defaults. Existing entries belong to Main. Transfers stay outside income and expense totals. Goal history starts with the first change after migration.
- 0006 adds goal dates, contributions and priority, pausing of recurring bills, and versioned personal trackers for loans, shared expenses, spending limits and challenges.
- 0007 adds email verification timestamps and expiring action tokens. Changes to passwords and email addresses invalidate relevant codes. Existing password formats remain readable.

- 0008 adds the authenticators table. Apply it before deploying the new login handler. Keep the same 32-byte random AUTHENTICATOR_KEY encoded as 64 hexadecimal characters in server secrets across deployments. Enrollment stays unavailable until this key is configured. Losing the key locks enrolled users out. Enrollment requires a current password and an authenticator code. Keep the single-use recovery code safe and separate.

Email reset and verification controls appear only when the Pages environment has a verified Resend sender in MAIL_FROM and a server secret RESEND_API_KEY. The optional mail provider sees the address and code. Never commit credentials. Codes expire after 15 minutes. Delivery requires a configured domain and must be checked separately.

Workers AI is opt-in for generated suggestions. Common calculations run locally. Server conversations use D1 and may include up to four recent excerpts and financial summaries when AI is enabled. Clearing transactions does not remove chats. The existing server limits remain in place.

## Android

Use JDK 21 and an Android SDK with platform 35, build-tools 35.0.0 and platform-tools. Set JAVA_HOME and ANDROID_HOME, then run `npm run apk`. The Gradle wrapper builds android/app/build/outputs/apk/debug/app-debug.apk. The package ID is com.moneta.expensetracker. For a release, use a privately managed signing key and increment versionCode. Never distribute a debug key. A device with an existing differently signed package cannot install this as an update. Back up unsynced data before changing installs.

The APK bundles local HTML, styles, JavaScript, icons, fonts and OCR data. Native API requests target https://moneta-d4t.pages.dev. Deploy the upgraded backend before testing enhanced account features. The ordinary web build uses same-origin requests. To return to the web build after Android packaging run `npm run build`.

After an online login with the upgraded API, Android caches a Keystore-encrypted SQLite snapshot and a queue for transaction creation, editing and deletion. A device offline at startup can display its last local copy. Sync runs on reconnect, on resume with pending changes, on a retry timer while active and from Profile. A revision mismatch asks before discarding a local change. Other signed-in writes require connectivity. Explicit sign-out blocks while changes are pending and removes this installation's local cache. Server session revocation cannot remotely erase offline data. The optional device lock uses Android biometrics or the device credential. Cloud-profile receipt attachments are encrypted locally in IndexedDB. Export them before sign-out. Local-profile attachments are part of the encrypted device snapshot.

Notification review is disabled until the user selects sources and grants Android notification access. Parsing happens locally. It is heuristic and may miss duplicates, failures, reversals, unsupported formats or merchants. Confirm against statements before saving. Disable detection from Profile and revoke system permission if no longer needed. Do not enter bank passwords, card details or PINs. Reminders schedule only the next listed bill dates. Stopping tracking has no effect on providers.

## Release workflow

The Android workflow builds unsigned artifacts for PRs. Configure required reviewers and restrict the android-production environment to main. Store ANDROID_KEYSTORE_BASE64, ANDROID_STORE_PASSWORD, ANDROID_KEY_PASSWORD and ANDROID_KEY_ALIAS as protected GitHub secrets. Set ANDROID_CERT_SHA256 to the lowercase hex digest of the expected signing certificate. Use the original production key for upgrades.

After device testing and approval, dispatch Android from main with publish enabled and release notes. The workflow checks the signing certificate and application ID, then publishes Moneta.apk and its checksum in a versioned GitHub release. Verify the APK independently and set ANDROID_RELEASE_SHA256 in the Pages environment to the approved lowercase digest. Redeploy Pages to activate changes. The download route requires the GitHub asset digest to match. Without a match it returns a coming-soon response. The QR code points to the public download page.

## Financial assumptions

- Manual opening balances apply before recorded activity. Negative credit balances count as debt. Credit limits are excluded. Changing currency relabels the figures without an exchange rate.
- Safe to Spend uses current liquid funds less recorded goal reserves, capped by the remaining monthly limit if set. It subtracts future recorded expenses and next unpaid charges once, then divides by remaining calendar days including today and rounds down to cents. Savings are assumed to be held in the tracked accounts. Avoid entering the same obligation manually and as a recurring bill.
- Monthly bills post through today in UTC on local startup and signed-in sync. Dates clamp at month end and return to the original day when possible. Marking paid records an expense today and advances the cursor. Paused periods are skipped on resume.
- Loans, group payments, custom limits and self-reported challenges are separate trackers. They do not create ledger entries.
- Net worth estimates include wallet balances, receivables and outstanding debt. Historical estimates assume opening amounts applied throughout. Loan cash movements must be reflected separately in account balances.
- CSV accepts the six columns produced by the transactions screen. Use the JSON backup for a full local restore. Keep a separate D1 disaster recovery plan.

See RELEASE-CHECKS.md for validation and known gaps.
