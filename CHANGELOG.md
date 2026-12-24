# Changelog

All notable releases for **Last Donkey — Rang Vapas** (`com.lastdonkey.game`).

## v1.10 (`versionCode 11`) — 2026-12-24
- **Android release version bump**
  - Updated `android/app/build.gradle` to `versionName "1.10"` and `versionCode 11` (keeping `com.lastdonkey.game`, signing configuration, Firebase, Google Sign-In, gameplay, and player data untouched).
  - Updated default server update policy (`src/server/appUpdatePolicy.ts`), `.env.example`, `PLAY_STORE_DRAFT.md`, and regression test assertions to `1.10` / `11`.
- **Android startup & recovery reliability** (carried into this build)
  - Retains the allowlisted `shouldInterceptRequest()` local recovery asset serving in `MainActivity.java`, inline `152×152` WebP logo in `android-shell/offline.html`, 3-minute / 12-attempt exponential backoff with ±10% jitter, single-flight mutex, JSON `{"ok":true}` health check, `lastdonkey:app-resume` / `visibilitychange` / `online` recovery handlers, safe `LastDonkeyStartup` diagnostic logging, `OPTIONS`/`HEAD /healthz` support in `server.ts`, and hardened `.github/workflows/server-health-check.yml`.

## v1.9 (`versionCode 10`) — 2026-12-23
- **Google Sign-In reliability & legacy account linking migration**
  - Excluded `/auth/` routes from service worker navigation fallback and added `NetworkOnly` runtime caching for `/auth/` and `/api/avatars/` in `vite.config.ts`.
  - Switched Android Credential Manager explicit sign-in button in `MainActivity.java` from `GetGoogleIdOption` to `GetSignInWithGoogleOption`.
  - Added sanitized diagnostic error codes (`CONFIGURATION_ERROR`, `NETWORK_ERROR`, `CREDENTIAL_PROVIDER_UNAVAILABLE`, `UNAVAILABLE`, `INTERRUPTED`, `NO_GOOGLE_ACCOUNT`, `CANCELLED`) without logging tokens, nonces, or emails.
  - Added one-time **Link Existing Account** migration (`account_link_challenges` table, `AccountLinkModal.tsx`, `/api/auth/google/link/{password,recovery/request,recovery/confirm,cancel}`): verified Google accounts matching eligible legacy email-based accounts (`null`, `email`, `email_phone`; never `play_reviewer` or already-linked Google subjects) prove ownership via password or a bound 6-digit email recovery code before atomically linking to the original permanent Player ID. Normal email registration/login remain disabled (`ENABLE_EMAIL_AUTH=false`).
  - Added Gmail HTTPS REST API (`gmail.send` OAuth refresh token) as a transactional email provider (`EMAIL_PROVIDER=gmail`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_SENDER_EMAIL=lastdonkeygame@gmail.com`) compatible with free Render hosting, retaining Resend, SendGrid, and Postmark, with in-memory access-token caching, single 401 refresh retry, RFC 2822 header-injection defense, safe revocation handling, and player-friendly error messages.
  - Added duplicate-participation guard in `roomManager.joinRoom()` so the same permanent `profilePlayerId` cannot occupy two seats in the same multiplayer match from multiple devices or tabs.
- **Background music**
  - Replaced the procedural loop in `src/lib/backgroundMusic.ts` with the owner-approved **Soft Jazz Lounge** MP3 (`/assets/aistudio/01-Soft-Jazz-Lounge_eb0bc49e.mp3`, 20.04s stereo, 441 KB) using an isolated Web Audio `AudioContext` with sample-accurate equal-power crossfade looping (1.5s fade + tiny edge-silence trim + resume offset) across all four game modes, three themes, and 2–12 players.
  - Enabled by default at low volume (`musicEnabled: true`, `musicVolume: 0.25`) after user interaction, persisted in `localStorage`.
  - Retained the independent Background Music ON/OFF toggle and 0%–100% volume slider in Audio Settings alongside the single music-note icon in the gameplay header.
  - Automatically ducks during voice chat and pauses when the app moves into the background (`visibilitychange` / `pagehide`). Remains isolated from SFX, timer ticks, card effects, and Foxy tutorial narration.
  - Added a `NetworkOnly` service worker rule for `/assets/aistudio/*.mp3` in `vite.config.ts` to prevent HTTP 206 range-request cache conflicts.
- **Custom profile pictures**
  - Added inline **Upload Photo** inside the existing `AvatarPicker` with interactive square crop, zoom, pan, preview, Save/Cancel, and revert to any of the 36 built-in avatars.
  - Added local-only single-human-face validation (zero external AI calls, zero biometric/landmark storage, MIT `pico.js` 235 KB cascade) with lazy-loaded client auto-centered crop suggestion (`Center Face` reset) and final-crop verification, plus authoritative server-side validation inside a bounded `worker_threads` pool (`GET /api/avatars/face-model`, upload rate limit). Rejects no-face, multi-face, animals, scenery, cartoons, and heavily blurred images with `"Please upload a clear photograph containing a single human face."` while preserving existing stored photos untouched.
  - Added lightweight, non-distorting perimeter animations for all 12 game events on custom uploaded photos (Active turn, CUT, Annoyed, Shocked, Sad, Crying, Sigh of relief, Happy, Victory, Dizzy, Last Donkey, Voice chat), respecting the animation ON/OFF toggle and `prefers-reduced-motion`.
  - Added server-side **`sharp`** processing (`src/server/avatarProcessor.ts`): rejects SVG/HTML/spoofed/animated/corrupted/>5 MB files, center-crops to square WebP (`<= 256×256`, `<= 48 KB`), and strips all EXIF/GPS/XMP metadata before storing in Turso.
  - Served avatars via same-origin `/api/avatars/:playerId?v=<updatedAt>` URLs so raw base64 image data is never sent over WebSockets; synced across Home, Profile, lobbies, gameplay, results, and leaderboards.
  - Added self-service removal (`DELETE /api/profile/me/avatar`), player abuse reporting (`POST /api/avatars/:playerId/report` + Leaderboard inline dialog), and Admin Dashboard moderation queue (`GET /api/admin/avatar-reports`, remove photo, dismiss report).
- **Admin Dashboard**
  - Made all six overview KPI cards (**Registered**, **Guests**, **Games Played**, **Active (24h)**, **Push Devices**, **Alerts Sent**) clickable to open dedicated on-demand detail views (`AdminMetricDetailPanel.tsx`) with search, filters, sorting, pagination, refresh, zero background polling, and consistent Classic/Midnight/Legacy responsive styling.
  - Added RBAC-protected, `no-store` detail endpoints (`GET /api/admin/matches`, `GET /api/admin/push-devices`, `GET /api/admin/notifications`, and extended `GET /api/admin/players`) matching overview counts exactly while masking player emails and replacing raw FCM tokens with non-reversible SHA-256 `dev_<8hex>` fingerprints.
  - Added inline targeted player notifications directly from player and push-device detail rows.
  - Added additive nullable push-dispatch tracking columns on `notifications` to record actual FCM HTTP v1 server acceptance for future sends while honestly displaying pre-tracking rows as **Untracked (legacy)** and noting that confirmed per-device delivery receipts are not available via the FCM HTTP v1 server API.
- **Android startup & recovery reliability**
  - Fixed broken recovery logo and query-parameterized `/offline.html?...` loading caused by Capacitor 8 `WebViewLocalServer.isErrorUrl()` exact-string matching via allowlisted `shouldInterceptRequest()` serving in `MainActivity.java` and an inline `152×152` WebP logo embedded directly in `android-shell/offline.html` (synced via `npx cap sync android`).
  - Replaced the 5-attempt startup recovery cap with controlled 3-minute (12-attempt) exponential backoff with ±10% jitter, single-flight mutex, JSON `{"ok":true}` health validation against captive portals, `lastdonkey:app-resume` / `visibilitychange` / `online` lifecycle recovery, safe `LastDonkeyStartup` diagnostic logging, `OPTIONS`/`HEAD /healthz` support in `server.ts`, and a hardened `.github/workflows/server-health-check.yml` keep-alive check. **Requires a new signed Android AAB build.**
- **Privacy & compliance**
  - Updated `PrivacyPolicyScreen.tsx` and `PLAY_STORE_DRAFT.md` Data Safety disclosures for optional uploaded profile photos, metadata stripping, reporting, and moderation.

## v1.8 (`versionCode 9`) — 2026-12-23
- Official Firebase project integration (`directed-sonar-517419-p8`, `57780952656`) with Firebase Auth RS256 verification, Notifications bell + FCM background push, fail-closed RBAC Admin Dashboard, Analytics/Crashlytics/Performance/Remote Config native bridge, and `PrivacyPolicyScreen.tsx`.

## v1.7 (`versionCode 8`) — 2026-12-22
- Closed-testing release prep, multi-client `GOOGLE_ANDROID_CLIENT_IDS` allowlist verification, and landscape clearance validation across 6P/12P and all three themes.

## v1.6 (`versionCode 7`) — 2026-12-21
- Theme Selector Modal fit across portrait/landscape/desktop, Settings dedupe, and native Android Credential Manager Google Sign-In bridge.
