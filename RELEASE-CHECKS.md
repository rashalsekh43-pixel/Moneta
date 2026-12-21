# Moneta 1.1 release review

The feature branch has a Cloudflare Pages preview. Production still uses the previous release. Use sample records on preview. Browser storage is origin-specific and preview accounts use a separate D1 database.

## Verified

- Built the production web client and checked the bundled script syntax. This project uses JavaScript and has no configured TypeScript check.
- All 16 Node tests passed with local Pages running. Coverage includes legacy authentication, ledger preservation during migration, account isolation, budget and bill behavior, transaction queue conflicts, repeated imports, rollback on foreign IDs, one-use recovery and authenticator replay rejection. Email delivery and release metadata were simulated.
- Applied additive migration 0008 on local and preview D1. Preview foreign key checks returned no violations. Verified preview assets, database health, registration, session list, sign-out, sign-in, wallet, transaction, budget and goal creation. Removed the disposable account.
- Chromium tests exercised startup without login, dismissible setup, persistent transaction edits, local-to-cloud confirmation, duplicate import, return to a separate local workspace, demo isolation and theme persistence. Checked dashboard widths of 320, 360, 390, 412, 768, 1024 and 1440 pixels. Verified English, Hindi and Bengali greetings. Public pages returned HTTP 200 and the unconfigured APK route returned HTTP 503.
- Restored a version 3 backup with wallet, opening balance, transfer, transaction, receipt, goal history, bill, debt, group, challenge, limit and budget. Exported with a password, cleared records, restored, restarted Chromium and compared the records with the source.
- Exercised bundled Android assets using a simulated offline bridge, including setup, saving, denied unlock and successful unlock. Checked the private debug package with apksigner and aapt. It uses com.moneta.expensetracker, API 23 minimum, target 35, v1 and v2 signatures. Some META-INF entries lack separate JAR protection. Review signing before publication.

## Before merging and publishing

1. Apply 0008_authenticator.sql on production D1 before deploying the new login handler. Verify a restorable backup, binding and pending migrations first. Never recreate the database.
2. Configure a protected AUTHENTICATOR_KEY for two-factor enrollment. Set MAIL_FROM and RESEND_API_KEY for verification and recovery emails. Verify real delivery and expiry with the intended sender.
3. Test an upgrade on physical Android hardware with the same signing identity. Check offline cold launch, reboot, splash timing, fingerprint and device PIN, keyboard, widget, insets, receipts, sharing, notification permissions, duplicate detection, background lock, cookies and session changes. No physical phone or emulator test was performed here.
4. Set up the protected signing environment and approve the production APK checksum as described in README.md. The debug build is for private testing. No production signing key is included.

## Limits

- The animated artwork uses the existing repository recreation of the supplied logo. The original upload was unavailable as a standalone file.
- Translations are partial. Avatars use initials. Device credentials support the Android PIN. There is no separate app PIN or custom lock timeout.
- Replace and recovery apply to local profiles. Cloud imports add missing IDs, preserve matching cloud records and leave receipts on the device. Local imports are limited to 64 MB and cloud requests to 4 MB plus D1 batch limits. Cloud ledger reads retain the 10,000-row limit. Categories are the existing fixed set.
- Offline launch is supported by packaged Android assets. The website requires connectivity to fetch the application. Browser storage can be evicted. Keep a separate backup.
- Financial health and historical net worth are estimates. Opening balances are assumed to apply to the full history. Notification parsing requires user review. Reminders cover the next scheduled bill dates. Wrapped is a single portrait summary and PDF uses browser print.
