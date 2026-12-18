# Release readiness — 2026-12-12
Internal draft; not a published privacy policy or completed Play declaration.

## Verified by source inspection
- `src/lib/rankingConfig.ts`: approved 2–6 player matrix, shared safe ranks, -10 donkey, minimum two verified humans, no starting bots, UTC weekly/monthly periods. Existing -10 abandonment, 12 same-pair matches/24h guard, safe percentage and activity tie-breaks need owner acceptance. Comments mention three missed turns; reconcile with approved two-turn removal rule before changing behavior.
- `src/server/db.ts`: Turso configuration and schema for accounts, sessions, verification challenges, ranking transactions and aggregates. Local SQLite fallback exists.
- `server.ts`: authenticated account DELETE route, OAuth callback and leaderboard endpoints.
- `src/server/authService.ts`: deletion clears account contact and credential fields, revokes sessions, removes challenges and leaderboard aggregates. Match participant display names, standings JSON, ranking transactions and other linked records are not explicitly erased by this method. Audit retention and anonymization, including live room sessions, backups and logs. Google-only deletion has no password check; assess recent reauthentication.
- `src/server/authAndLeaderboard.test.ts`: test cases for verification, recovery, deletion and OAuth. Test presence is not a passing run.
- `.gitignore`: environment files and signing keys excluded; this does not prove historical secrets were never committed.

## Deployment checklist
- Owner reports Google login working and Turso secrets configured. Verify remote connection, migrations and restart persistence in deployed environment. Do not copy or delete local data without backup and migration plan.
- Use separate databases for dev/preview and production; deployment IDs alone do not isolate profiles or rankings.
- Confirm production OAuth redirect URI, public audience and consent screen.
- Verify email delivery to unrelated addresses using a verified sender domain; SMS remains disabled.
- Never put secrets in Git or logs.

## Draft privacy disclosure inventory (verify before publishing)
Account identifiers, display name/avatar, Google identity and email, optional phone, password/recovery hashes, age and consent timestamps, session metadata, verification challenges, match history and ranking data. IP-based rate limiting and optional private-room microphone/WebRTC are previously documented; verify current providers, logs, audio routing and retention. Purposes: authentication, recovery, multiplayer, ranking, abuse prevention and support. Confirm actual recipients, encryption, retention, deletion and applicable legal rights. Support: lastdonkeygame@gmail.com.

## Draft terms topics
Adults 18+; no real-money wagering or monetary value of points; fair play; no harassment, impersonation or collusion; public ranking eligibility and scoring; account deletion; reporting and moderation. Do not claim unverified enforcement. Publish versioned terms and privacy acceptance only after reviewing actual implementation.

## Play submission gates
Public privacy and deletion URLs; in-app deletion and external request flow; test associated-data removal; report/block and moderation; microphone disclosure; age gate including guests; data safety inventory and provider/retention verification; content rating, ads declaration, app access; asset/audio commercial rights; real-device smoke tests; signed AAB and account-specific closed testing requirements. Prior signed AAB does not certify latest code. No release or paid services authorized by this document.

## Validation
Source inspection only; no runtime tests or deployment performed. Keep main unchanged until review.
