# Google Play listing — draft
Owner-approved audience: adults 18+. Support: lastdonkeygame@gmail.com.
Suggested title: Last Donkey – Rang Vapas
Short description (under 80 characters):
Play Rang Vapas with friends, challenge bots and avoid being the last donkey!

Full description:
Enjoy Last Donkey (Rang Vapas), a classic card game where timing, strategy and following suit matter. Play with 2–6 players and try to empty your hand before everyone else.

Play online in public rooms, invite friends to private rooms, practice against bots or share a device with pass-and-play. Choose Easy, Medium or Hard difficulty. Learn the rules with Foxy's guided tutorial, customize your avatar and review your game history. Optional voice chat is available in private rooms.

Intended for adults aged 18 and above. No real-money wagering. Support: lastdonkeygame@gmail.com.

## Submission worksheet (not a completed declaration)
- Category: Game / Card; free distribution proposed. Ads declaration requires final dependency/runtime audit.
- Data inventory from inspected source (v1.10 / `versionCode 11`):
  - **Personal info & Auth**: Display nickname, player ID, hashed authentication/recovery credentials, Google Sign-In email/subject (and Firebase Auth on Android).
  - **Optional user-uploaded profile photo**: Picked via system photo/file picker (no broad storage permission). Server-side `sharp` pipeline validates PNG/JPEG/WebP, crops to square WebP (`<= 48 KB`), and strips all EXIF/GPS/XMP metadata before storing in Turso. Served via `/api/avatars/:playerId`. Supports self-service deletion, player abuse reporting (`avatar_reports`), and admin removal.
  - **App activity & diagnostics (Android)**: Match participation/history, optional Firebase Cloud Messaging (FCM) push token, Firebase Analytics, Crashlytics, Performance Monitoring, and Remote Config (Analytics & Crash Reports can be toggled off in Settings; push alerts opt-in only).
  - **Audio / Voice / Chat**: Optional microphone access for private-room WebRTC voice chat (never recorded); ephemeral room text chat with profanity filtering and 30-day abuse report retention; IP-based rate limiting.
  - Verify actual hosting/database/relay providers, logging, retention, encryption in transit/at rest, and deletion before submitting Play Console Data Safety.
- Content rating: disclose multiplayer interaction, player names, custom profile photos, reactions, text chat, and private voice chat accurately. Adult target audience does not determine rating.
- App access: verify guest onboarding and provide reviewer instructions for multiplayer/voice.
- Privacy Policy URL (`https://lastdonkey.onrender.com/privacy`) and Account Deletion URL (`https://lastdonkey.onrender.com/delete-account`) implemented in source and linked together; verify live after Render deployment.
- Assets: existing logo candidate; verify 512x512 icon, create 1024x500 feature graphic, capture genuine release screenshots.
- Release notes draft (v1.10): Fixed Android startup recovery and broken recovery-screen logo with extended automatic reconnection (up to 3 minutes), improved server health checks, and retained all v1.9 features (Google Sign-In reliability, Soft Jazz Lounge background music, custom profile photos with local face validation and animations, and Admin Dashboard enhancements).
- Blockers: real-device Android Credential Manager, FCM, and startup recovery verification, Play Data Safety form submission, audio/asset commercial rights confirmation, GitHub Actions signed v1.10 AAB build, and closed testing review. No publication authorized.
