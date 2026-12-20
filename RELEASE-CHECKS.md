# Release checks

## Local evidence

- Built and verified Moneta 1.0 debug for com.moneta.expensetracker, minimum Android API 23 and target API 35. APK v1 and v2 verification passed. The verifier warns that some META-INF entries lack individual JAR signature coverage. APK v2 covers the package on Android 7 and later. Use private release signing and review these warnings before distribution.
- Checked the packaged launch activity, Vault and PaymentListener classes, production endpoint, local web client and decompressed English OCR data. No emulator or physical Android installation test was performed.
- The new wordmark was generated from the chat image because the original upload was unavailable as a file. Compare it with the original before publication.

- Tested the Android queue logic with a simulated bridge, including offline edits and conflict retention. Checked split rounding and CSV quoting.
- Built the same-origin web client and the Capacitor asset bundle.
- Exercised registration, login, password changes, session isolation, duplicate transfers, concurrent monthly posting, stale transaction revisions, debt overpayments, goal history and account removal against local Pages and D1.
- Tested upgrades from the original schema and single-use password resets against SQLite with a mocked mail provider.
- Checked guest entry, duplicate transactions, manual accounts and transfers in Chromium at 360 and 1280 pixels. Ran a signed-in flow at 390 pixels with a synthetic English receipt, encrypted local attachment, equal split and account deletion.

## Before public release

- Deploy and test the migrations on an isolated D1 preview with a representative backup. Compare totals and verify existing logins, plan dates, profile changes and export before switching production. The current ledger endpoint retains the original 10,000-row cap. Reconcile large ledgers before relying on balances.
- Exercise the APK on a physical Android phone. Verify cookie persistence, sign-out, cold start offline, queued create/edit/delete, two-device conflicts, restart during sync, biometric fallback, keyboard, insets, back action, OCR, share sheet and reminder permission denial.
- Use controlled test notifications from allowed and disallowed apps. Verify OTP filtering, failures, refunds, duplicate delivery, lock-screen privacy and disabling detection. Notification review is manual and cannot guarantee reconciliation.
- Test delivery and expiry using a verified email sender. Review AI consent and retention in the deployed environment. Perform a security and accessibility review. Generate a signed release package with an owner-controlled key.

## Scope still open

Full Hindi and Bengali coverage, complete multi-account restore, robust deduplication across payment sources, web offline ledger editing, arbitrary split-category ledger postings, configurable app-specific PIN and lock timeout, recurring income, automatic contribution reminders, advanced rollover automation and net-worth history still need work. PDF uses the browser print dialog. Wrapped is a single monthly or annual portrait summary. Weekly and custom limits are separate from the monthly daily allowance. Native mobile device behavior has not been certified.
