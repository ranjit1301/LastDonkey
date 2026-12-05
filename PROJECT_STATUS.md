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
## Known uncertainties
Real-device multiplayer/voice, signing continuity, cleanup and capacity need verification. See ROADMAP.md. Do not mark a task complete without evidence.
