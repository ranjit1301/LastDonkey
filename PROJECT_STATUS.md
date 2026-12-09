# Last Donkey — project status
Baseline: 2026-12-05. This is a handoff from development reports and owner testing, not a fresh full code audit.
Repository: https://github.com/ranjit1301/LastDonkey
Web: https://lastdonkey.onrender.com
Android package: com.lastdonkey.game
## Implemented (reported)
- Core card engine, practice bots, local/pass-and-play, public/private multiplayer, difficulty assistance.
- Profiles, unique avatars, expressions, four-frame relief animations, Rang Vapas reactions and table emojis.
- Room invites, reconnect, host transfer, AI host, rematch and reserved-seat handling.
- Private-room WebRTC voice chat, native Android microphone permission handling.
- Three-stage bilingual Foxy tutorial: card basics, rules, guided practice; optional onboarding.
- Stage 3 welcome-once, silent bot turns, no repeated generic narration, stabilized playback.
- Recovery test imports aligned with current recovery script.
## Latest verification
AI Studio reported 293/293 tests across 70 suites, clean TypeScript and production build. Owner confirmed Foxy voice playback and no repetitive player sounds. These are reported results, not independently rerun for this documentation commit.
## Audio
50 English MP3s recovered with zero additional paid TTS requests. GitHub Actions run 47442712066, artifact 15898454741 (expires 2027-01-03 UTC). Artifact link: https://github.com/ranjit1301/LastDonkey/actions/runs/47442712066/artifacts/15898454741
Recovery used original request timing/order; dialogue mapping not independently verified. All recovered byte sizes differed from original by 16893 bytes; reason not independently established. Do not assume all files permanently committed just because playback works. Verify repository inventory against public/audio/foxy/v2/manifest.json (51 EN and 51 TE expected including existing welcomes). Preserve recovery script and original welcome clips. Remaining Telugu generation subject to credit and licensing approval.
## Latest automated audit — 2026-12-05 (workspace report; not yet committed to main)
Google AI Studio reported:
- All 51 English MP3s committed in its workspace/GitHub history at 57ff466 and served by Render HTTP 200 audio/mpeg. The consistent 16,893-byte increase was traced to an ID3v2 GEOB header; MPEG payload sizes match. Manual dialogue spot-check remains open.
- Four room lifecycle/security fixes in the workspace: public vacancy timer cleanup on reduced capacity; voice/emoji/profile/host-transfer state cleanup on bot replacement, safe-finish detach and third missed turn; WebSocket/WebSocketServer error handlers; HTTP leave-session lingering socket detach. Five new regression tests reported.
- Hard bot cut-risk, returned-card logic, endgame and rules reviewed, with seven additional regression tests and no game rule changes.
- Reported checks in the workspace: 305/305 tests over 72 suites, TypeScript clean, production build clean.
**Integration warning:** As of this update, GitHub main was still 1ee1db6; these source changes and updated tests were NOT on main and were NOT independently tested here. Do not treat these as deployed fixes. The exact modified workspace files must be synced before their implementation can be checked off.
## Full-app modern skeuomorphic UI redesign — 2026-12-08 (workspace verified; not yet committed to main)
- Implemented a shared modern skeuomorphic design system in `src/index.css` (warm ivory/cream beveled panels, subtle vertical beige linen canvas texture, brushed silver and brass metallic controls, raised emerald primary CTAs, recessed inputs/tracks, enamel avatar frames, reduced-motion support) and reusable UI primitives in `src/components/SkeuoUI.tsx` (`SkeuoPanel`, `MechanicalCounter`, `AnalogCountdownTimer`, `TactileProgressBar`, `SkeuoTopBar`).
- Redesigned all screens and overlays consistently with zero gameplay, rules, bot AI, multiplayer, voice chat, audio, tutorial logic, or Android signing changes and zero fictional currencies/rewards/badges:
  - Home (`WelcomeScreen`, matching approved Sample 1 with real combined stats counters), Create Game (`CreateGameScreen`, `DifficultySelector`, `AvatarPicker`), Lobby (`GameLobbyScreen`), Live Gameplay Table (`CardTableScreen`, `BotAvatar`, `PlayerHandTray`, `VoiceChatControls`, `TableEmojiBar`, `DiscardedCardTracker`, `MediumAssistBar`, `TrickOutcomeNotification`, `ConnectionBanner`, `OfflineIndicator`), Results & Rematch (`GameResultsScreen`, `TrickHistorySection`), Profile & Stats (`ProfileScreen`, `ProfileAccordion`), Settings & PWA install (`SettingsScreen`, `PWAInstallButton`), Rules (`HowToPlayScreen`), Modals (`MakeHostConfirmModal`, `FacialExpressionDemoModal`), and all three bilingual Foxy Tutorial stages (`FoxyTutorialScreen`, `FoxyGuidedPractice`, `FoxyMascot`).
- Verified visually via headless Chromium screenshots at mobile (`390x844`) and desktop (`1280x800`) across Home, Lobby, Live Gameplay Table (4P & 6P), Game Results, and Foxy Stage 3 Guided Practice with 0 console/page errors; caught and fixed Tailwind v4 `.skeuo-screw` corner positioning, narrow mobile topbar greeting spacing, mobile `"Practice vs Bots"` button fit, and duplicate local lobby subtitle.
- Added 8 UI design-system regression tests in `src/lib/skeuoDesignSystem.test.ts` (wired into `package.json`).
- Automated verification in workspace: **313/313 tests passing** across 73 suites (305 baseline preserved + 8 new UI tests), `npx tsc --noEmit` clean, `npm run build` (Vite + PWA) clean, and `npm run lint` clean.
## Gameplay table skeuomorphic refinement — 2026-12-08 (workspace verified; not yet committed to main)
- Surgically refined the live gameplay table (`src/index.css`, `src/screens/CardTableScreen.tsx`, `src/components/PlayerHandTray.tsx`, `src/components/PlayingCard.tsx`, `src/components/MediumAssistBar.tsx`) without redesigning other screens or altering any gameplay rules, bots, timers, animations, voice chat, or audio:
  - Softened the vertical linen canvas texture (`.cream-surface` / `.skeuo-canvas`) and upgraded metallic button luster, bevel highlights, and directional shadows (`.skeuo-btn-silver`, `.skeuo-btn-brass`, `.walnut-rail`, `.skeuo-btn-emerald`, `.skeuo-btn-ivory`).
  - Enhanced the recessed emerald playing surface (`.skeuo-table-well`, `.skeuo-felt-surface`) with parlor-lamp radial depth, subtle wool-baize micro-grain, and an inlaid champagne hairline inner ring, paired with a balanced 3-zone vertical layout (`Suit` plaque, spacious played-card arena with crisp dark-emerald nameplates, bottom turn/countdown bar).
  - Eliminated overlapping suit indices and ghosted card bleed by replacing translucent dimmed cards (`opacity-40`) with opaque `.card-ivory-dimmed` / `.card-ivory-muted` surfaces, parting the card immediately following a lifted selected card (`.hand-card-selected-gap`), and tightening court card / Ace of Spades center emblems so they never crowd corner pips.
  - Compacted opponent seats (horizontal plaques on desktop for 2–6 players and mobile 2–3 players; crisp single-row mobile grid for 4–6 players) raised to `z-20` so reactions/badges never clip behind the table bezel, fixed narrow-mobile room-code truncation, and tightened the hand container and `MediumAssistBar` padding without reducing card readability or touch targets.
- Visually verified via headless Chromium screenshots at mobile (`390x844`) and desktop (`1280x800`) across 2-player Medium, 4-player Easy, and 6-player Easy mid-trick tables (including lifted selected cards, suit-jump chips, and multi-card tricks) with 0 console/page errors and 0 viewport overflow.
- Automated verification in workspace: **313/313 tests passing** across 73 suites, `npx tsc --noEmit` clean, `npm run build` (Vite + PWA) clean, and `npm run lint` clean.
## Known uncertainties
Real-device multiplayer/voice, signing continuity, cleanup and capacity need verification. Workspace UI redesign, gameplay table refinement, and earlier 2026-12-05 fixes still require commit/merge to GitHub `main` and deployment before treating as live in production. See ROADMAP.md. Do not mark a task complete without evidence.

