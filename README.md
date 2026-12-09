# Family Budget & Expense Tracker
Built from *Master Requirements v2.6* (kept at `docs/requirements-v2.6.docx`, the source of truth).
Stack: React + Vite PWA, Firebase Auth + Firestore (Spark plan, no server code), GitHub Pages.

## Status (progress log)
| Date | Phase | Done | Notes |
|---|---|---|---|
| 2026-12-09 | 0 + 1a (core) | F-01, F-02, F-03, F-05, F-10 to F-12, F-17, F-20(partial), F-30, F-31, F-40 to F-42, F-45(partial), F-90, F-91, F-100 to F-101, F-104, F-130, F-160, F-170, F-171(delete/restore), F-179, F-186, F-189, F-180(basic) | Rules tests written, not yet run (need emulator) |

| 2026-12-09 | 1a (cont.) | F-12 history screen, F-20 transfers, F-31 edit + 10 s undo, F-36 basic search, F-45 sub-category totals, F-200 presets | rules updated: transfers, presets |

**Next:** copy last month (F-19), sub-category editing (F-14/15), mid-month start (F-150), notification centre (F-163), theme toggle, 1a acceptance run on two phones. Then Phase 0 leftovers: device list (F-161), app lock (F-04), then 1b.

## Setup
1. Firebase console → new project (Spark) → enable Google sign-in + Firestore (production mode). Add a Web app; copy config.
2. `cp .env.example .env` and fill it in. `npm i && npm run dev`.
3. `npx firebase deploy --only firestore:rules` (rules in `firestore.rules`).
4. Add authorised domain `<username>.github.io` in Firebase Auth settings.
5. GitHub repo → Settings → Pages → Source: GitHub Actions; add the 4 `VITE_FIREBASE_*` repo secrets.
Tests: `npm test` (logic), `npm run test:rules` (security rules, needs Java + emulator).

## Continuing in another AI tool
Paste requirements v2.6 + this repo + the table above, then use Prompt H from section 17.
