# Family Budget & Expense Tracker
Built from *Master Requirements v2.6* (kept at `docs/requirements-v2.6.docx`, the source of truth).
Stack: React + Vite PWA, Firebase Auth + Firestore (Spark plan, no server code), GitHub Pages.

## Status (progress log)
| Date | Phase | Done | Notes |
|---|---|---|---|
| 2026-12-09 | 0 + 1a (core) | F-01, F-02, F-03, F-05, F-10 to F-12, F-17, F-20(partial), F-30, F-31, F-40 to F-42, F-45(partial), F-90, F-91, F-100 to F-101, F-104, F-130, F-160, F-170, F-171(delete/restore), F-179, F-186, F-189, F-180(basic) | Rules tests written, not yet run (need emulator) |
| 2026-12-09 | 1a (cont.) | F-12 history screen, F-20 transfers, F-31 edit + 10 s undo, F-36 basic search, F-45 sub-category totals, F-200 presets | rules updated: transfers, presets |
| 2026-12-09 | 1a (cont. 2) + Phase 0 leftovers | F-13 (add/rename/reorder/archive), F-14/F-15 (sub-categories with amount, due day, note; itemised vs not-yet-itemised; raise-parent prompt), F-16 (buffer flag), F-19 (period start with plan snapshot), F-102 (start-day setting), F-150 (mid-month opening entries), F-163 (notification centre + per-user prefs), F-100 (theme toggle), F-04 (PIN lock), F-161 (device list), F-152 (partial: mid-month step skip/resume) | **Security fix:** household `update` rule let a non-member write themselves into `members`; now checked against the before-state. 31 logic and render tests pass; rules tests extended but still not run (emulator download blocked in the build sandbox). |
| 2026-12-09 | 1a complete (pending two-phone run) | F-32 (big keypad, recent categories), F-130 (editable payment methods), F-173 (duplicate warning), F-36 (filters: category, method, person, date, amount), F-181 (stale-copy guard: `rev` on expenses, enforced in rules), F-174 (already stored: date + createdAt), I.24 (More > Data check: rebuild from ledger, compare, fix) | 45 logic and render tests pass. **Deploy order: app first, then `firestore:rules`** (the new rule rejects edits that do not send `rev`, which the previous app version does not). |

| 2026-12-09 | 1b | F-06 to F-09 (income sources, mark received with actual amount and date, expected vs received, shortfall flags, one-off income), F-50 to F-54 and F-57 (shopping list with checkboxes, items with qty, unit, planned and actual price, store, note and tag; tick asks the price and creates exactly one expense; totals and remaining Essentials and Food budget; master template that builds each month's list), F-113, F-115, F-117, F-197 (pawn loans, Renew, banner from 30 days, Overdue, reminders in the Alerts list and on the dashboard every time the app opens), F-199 (.ics file, alarms 30, 14, 7, 1 days), F-92, F-93, F-162, F-182, F-184, F-198 (Drive backup verified by checksum and counts, restore preview, restore into a new household, local .zip export, 24 hour and failure warnings) | 96 logic, render and data-operation tests pass. New rules are covered by emulator tests that have not been run yet. Drive needs setup, see "Google Drive setup". |

**Still open for sign-off (1a and 1b):** the two-phone acceptance run (section 13.1) and `npm run test:rules` on a machine with Java. Filters cover the loaded period only (quota-safe); tag and funding-source filters come with Phase 2. Duplicate warning checks the loaded period too. Next: Phase 1b.

**Run first on your machine:** `npm run test:rules` (needs Java). It has never run; it is the release-blocking I.4/I.22 check.

## Decisions and known gaps (read before building on this)
- **Invite code is lifetime**, which conflicts with F-02/F-160 (7-day expiry, editable). Left as is because it was a deliberate earlier choice; the rules still enforce single use and revocation. Say if you want the 7-day default back.
- **F-19:** a category's `planned` is live and carries into each new period by itself. Starting a period now saves a snapshot of the plan (`periods/{id}.plan`) and later edits keep it current. Home still reads the live plan; reports in Phase 4 should read the snapshots, otherwise past periods will show today's plan.
- **F-102:** the start day can only change before any expense exists. Changing it later would split or overlap stored periods; allow it with month close in Phase 4.
- **F-150:** opening entries are expenses flagged `opening:true`, method `Opening`, dated on the period start, with fixed ids so a retry cannot double count. Phase 2 (accounts, reports) must exclude `opening` from income, new spending and account balances.
- **F-161 limit:** no server code on the free plan, so "sign out another phone" works when that phone is online or next opens the app. A thief who clears the browser's storage is not stopped; removing the phone in the Google Account security page is the real revoke.
- **F-04:** PIN only (per device, PBKDF2 hash, escalating lockout, "Forgot PIN" signs out). Fingerprint (WebAuthn) not built.
- **F-181 covers expenses only.** Sub-categories are an array on the category document, so two people editing the same category's sub-list at the same moment could overwrite each other (last write wins). Rare; revisit when needed.
- **F-181 offline:** an edit made offline from a stale copy is rejected when it reaches the server; the phone then shows a "changed on the other phone" message and the entry reverts to the latest version.

## Setup
1. Firebase console → new project (Spark) → enable Google sign-in + Firestore (production mode). Add a Web app; copy config.
2. `cp .env.example .env` and fill it in. `npm i && npm run dev`.
3. `npx firebase deploy --only firestore:rules` (rules in `firestore.rules`).
4. Add authorised domain `<username>.github.io` in Firebase Auth settings.
5. GitHub repo → Settings → Pages → Source: GitHub Actions; add the 4 `VITE_FIREBASE_*` repo secrets.
Tests: `npm test` (logic + screen render smoke tests), `npm run test:rules` (security rules, needs Java + emulator).

## Continuing in another AI tool
Paste requirements v2.6 + this repo + the table above, then use Prompt H from section 17.

## Google Drive setup (needed once for backups)
1. Google Cloud console, project `budget-planner-fbe90` (the Firebase project): APIs and Services, Library, enable **Google Drive API**.
2. APIs and Services, OAuth consent screen, Data access: add the scope `.../auth/drive.file` (the app can only see the files it creates). If the app is in Testing, add both Google accounts as test users.
3. First tap on "Back up now" opens a Google consent popup. Allow it.
Notes: the app cannot run in the background on the free plan, so it asks (banner and alert) when a backup is due and you tap once. The Drive token lasts about an hour and is never stored. Restore always goes into a new household; use More, Backup and export, then Households to switch, and create a fresh invite for your wife.

## Phase 1b design notes
- **Income:** expected income is the sum of active sources; until a source exists the plan uses Rs. 152,000. Marking a source received uses a fixed id per source and period, so it cannot duplicate.
- **Shopping tick:** the expense id is `shop-<itemId>`; unticking soft-deletes it and re-ticking revives it. The expense `rev` rule makes a simultaneous tick from the other phone fail instead of double counting. The tick only reads the loaded period; re-ticking an item from an earlier period needs a connection.
- **Pawn renew:** the renewal id is `<pawnId>_<old renewal date>` and the rules refuse updates, so two phones cannot renew the same date twice. Interest estimate uses the 6.1 formula and can be overwritten. "Also record as expense" books it to Debt repayment; untick it if you track that elsewhere.
- **Reminders limit:** the .ics file is a snapshot. After a renewal, download it again and import it; events keep the same UID so they update.
- **Phase 3 still to do for pawns:** payoff projection, reserve (F-118), redeem payment allocation (F-114, F-119).
- **Restore:** history entries are re-stamped with the restoring user in `by`; the original author is kept in `origBy`.
- **Not in this version:** receipt images (Phase 5), automatic background backup, 30-day purge of deleted entries.
