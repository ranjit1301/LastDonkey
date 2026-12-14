# Last Donkey — release roadmap
Updated 2026-12-09. Owner priority: Google Play release first; defer nonessential enhancements. Recommended closed beta first, production after eligibility and feedback. Do not repeat completed audits. Verify actual account-specific Play Console requirements before submission.
## P0 — prepare closed beta
- [x] Google Play developer account setup completed (owner reported); verify any remaining Console-specific checks.
- [ ] Confirm package com.lastdonkey.game, current signing certificate, release versionCode/versionName and secure upload key strategy; enroll in Play App Signing. Preserve existing app data where certificates permit; explain debug-to-release incompatibility if applicable. Never commit keys or passwords. Obtain owner approval before signing changes.
- [ ] Signed AAB CI workflow added in 489893e; target/compile SDK 36 confirmed. Configure play-release environment and four signing secrets, run workflow, verify signed AAB and Play native/policy requirements.
- [ ] Prepare store listing: app name, short/full descriptions, icon, feature graphic, real mobile screenshots, support contact and distribution settings.
- [ ] Prepare accurate privacy policy, Data Safety declaration, content rating, target audience, ads declaration and app access instructions; review voice chat, player names/emojis, moderation/report/block requirements, child safety and applicable user-generated content policies. Address mandatory gaps before submission.
- [ ] Verify commercial distribution rights for ElevenLabs audio and other assets; replace or disable unlicensed assets before distribution if needed.
- [ ] Smoke test release build on real devices: install/update, home and 2–6 player table visual acceptance, private/public multiplayer, reconnect/rematch/host transfer, voice across networks, permissions and teardown, WhatsApp links, offline modes and English dialogue spot-check. Fix release-blocking defects only.
- [ ] Confirm Render deployment and backend readiness; basic capacity/reliability checks and monitoring sufficient for invited beta. Re-run full tests, TypeScript, lint and production build on release commit.
- [ ] Upload signed AAB to internal testing if useful, then closed testing; recruit genuine testers and collect feedback. For applicable new personal accounts, at least 12 opted-in testers continuously for 14 days; verify current Console requirements. Keep testers informed and record feedback.
## P1 — production launch
- [ ] Resolve beta-blocking defects, verify voice reliability (including TURN needs), signing/update path and server capacity; expand load testing and monitoring before wider rollout.
- [ ] Apply for production access if required; complete review, store declarations and release approval. Publish only with owner approval; consider staged rollout where available.
## Deferred enhancements — after beta / production as appropriate
- [ ] Generate remaining 50 Telugu Foxy recordings only with credit and licensing approval; preserve existing clips.
- [ ] Privacy-conscious install/active-user/game analytics and secured admin dashboard; confirm scope.
- [ ] Additional visual polish, noncritical animation improvements and feature enhancements based on beta feedback.
- [ ] Further scalability/load testing, TURN infrastructure and advanced crash reporting beyond release needs; paid infrastructure requires approval.
- [ ] Further room cleanup, heartbeat/stale-seat/timer and Hard bot improvements only for newly confirmed issues; no repeated completed audits.
## Startup integration — 2026-12-09
- [x] Synced restored emerald (`#0C3724`) Last Donkey · Rang Vapas animated startup splash screen and 6 startup regression tests (`src/lib/startupSplash.ts`, `src/components/StartupSplashScreen.tsx`, `src/lib/startupSplash.test.ts`, `src/index.css`, `src/App.tsx`, `index.html`, `package.json`, `android-shell/index.html`, `android/app/src/main/assets/public/index.html`) onto `main` (469aa06); workspace verified 319/319 tests across 74 suites, clean TypeScript/lint/production build and mobile/desktop visual checks. Cold-launch / WhatsApp deep-link splash verification remains in real-device smoke testing.
## Completed / synced baseline
- [x] Stage 3 repetitive dialogue fix (owner confirmed).
- [x] Recover 50 English MP3s without extra TTS spend; all 51 EN files confirmed on main. Manual listening still pending.
- [x] Room cleanup, WebSocket error and leave-session fixes plus Hard bot regression tests synced in 6d76366; 305 tests reported by AI Studio.
- [x] Full-app skeuomorphic redesign and gameplay refinement synced; main 88accfde before this docs update, shared SkeuoUI and regression tests present, APK workflow passed. AI Studio reported 313/313 tests across 73 suites, clean TypeScript/lint/build and mobile/desktop visual checks. Real-device acceptance pending.
## Handoff
Record actual commits, test results and blockers in PROJECT_STATUS.md. Do not claim release approval, deployment or independently rerun tests without evidence. Do not spend credits or change signing without approval. Preserve all existing game rules and functionality. Prioritize release blockers; do not silently drop deferred tasks.

## Owner-approved compliance scope — 2026-12-11
- Intended audience adults 18+ only; official support/privacy contact lastdonkeygame@gmail.com. Identity verification pending. Signed AAB CI succeeded run 48635129368, artifact 16451235048, version 1.1/code 2; Play acceptance not tested.
- Before submission implement and verify age eligibility, versioned terms acceptance, public privacy/terms/community/deletion pages, authenticated profile deletion including associated data and session revocation, report/block and moderation workflows, microphone disclosure, accurate data inventory and retention policy. Review mascot/store presentation for consistency with adult audience; enable Restrict Minor Access in Console if appropriate. No real-money wagering to be introduced. Preserve gameplay and private-room voice. Verify commercial audio rights. Do not publish draft policies as factual until implementation and retention/provider checks are complete.

## Completed — 2026-12-12
- [x] Verified remote Turso connectivity, schema/indexes/migrations (`GET /api/health?db=1`), Google OAuth URL readiness, profile/match persistence across server restarts, and zero local SQLite fallback. (Ensure separate `TURSO_DATABASE_URL` values for dev, preview, and production deployments.)
- [x] Fixed individual bot character selection in Practice lobby with duplicate prevention and consistent in-game avatars/names.
- [x] Implemented 1.5s bot play delay, 2s success trick visibility, 5s failed/cut trick visibility with red cutting-card highlight, cut/collector details, live countdown, and paused timers across practice, private, and public games (368/368 automated tests + live WebSocket timing check; manual mobile/desktop visual check recommended).
- [x] Restored Fast (`400/850/1500ms`), Normal (`750/1350/2500ms`), and Relaxed (`1100/2100/3500ms`) game speeds via centralized `src/lib/gameTimings.ts` for Practice & Pass & Play, with synchronized Normal timings in Public/Private online rooms and speed-scaled animations.
- [x] Extended host-only individual bot character selection with duplicate prevention and real-time WebSocket synchronization to Public and Private multiplayer room lobbies.
- [x] Restored the original first theme of Last Donkey from GitHub commit `c22fe52e11f915d261dd2ec402fc5f91dad25de5` as the selectable **Legacy** theme with preview cards, local persistence, and full-screen wool-felt gameplay styling while preserving Classic (default) and Midnight (372/372 tests passing; manual visual check recommended as headless browser screenshots are unavailable in this container).
- [x] Fixed player seating randomization during rematches across Practice vs Bots, Pass & Play, Public rooms, and Private rooms using an unbiased Fisher-Yates shuffle (`src/engine/seating.ts`, `src/App.tsx`, `src/server/roomManager.ts`) that prevents repeating the previous clockwise arrangement for 3–6 players, preserves player/bot/profile/host identities, keeps the local player anchored at bottom, shuffles decks independently with `A♠` leading, and synchronizes authoritative seating across WebSocket clients and reconnects (382/382 tests passing across 86 suites).
- [x] Prepared secure, environment-driven provisioning for a dedicated, pre-verified Google Play reviewer account (`src/server/authService.ts`, `server.ts`, `scripts/provision-play-reviewer.ts`, `.env.example`) using existing scrypt email/password sign-in, full ranked/leaderboard access without OTP or Google Sign-In, automatic session revocation on password rotation, and strict protection against modifying existing player accounts (383/383 tests passing across 86 suites).





