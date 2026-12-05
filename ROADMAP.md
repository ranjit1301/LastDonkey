# Last Donkey — pending work
Updated 2026-12-05. Check actual code before implementation; some verification tasks may already be implemented. Priorities are suggested, not new owner-approved scope.
## P0 — preserve existing work and release stability
- [ ] Verify all 51 English MP3s (including welcome) permanently tracked in GitHub and served correctly; verify recovered dialogue mapping. If missing, integrate existing artifact before expiry; no paid regeneration.
- [ ] Verify current Android signing certificate and establish secure persistent signing/update path; preserve existing profiles/settings. Never commit private keys. Owner approval required before changing signing.
- [ ] Test private-room voice chat on real Android devices across Wi-Fi/mobile networks, including six players, mute/PTT, individual mute and teardown; verify public rooms reject voice.
- [ ] Test disconnect/rejoin, missed-turn removal, host transfer/AI takeover, home/reserved seats and rematch.
- [ ] Test WhatsApp invite/app links and APK update without data loss.
## P1 — stability and launch readiness
- [ ] Audit room cleanup, heartbeat, stale seats, abandoned rooms and timer validation; fix only confirmed gaps.
- [ ] Test Hard bot cut-risk and returned-card strategy, endgame and rules edge cases.
- [ ] Load test gameplay/signaling; measure capacity rather than guess.
- [ ] Evaluate TURN reliability and cost; configure only with approval.
- [ ] Add production monitoring/crash reporting with privacy safeguards.
- [ ] Verify commercial audio licensing, privacy policy, terms and Play Store release requirements.
## P2 — remaining features
- [ ] Generate remaining 50 Telugu Foxy recordings only after credit/licensing approval; preserve existing welcome and EN clips.
- [ ] Plan privacy-conscious install/active-user/game analytics and secured admin dashboard; confirm scope before implementation.
## Completed baseline
- [x] Stage 3 repetitive dialogue fix (owner confirmed).
- [x] Recovery test import mismatch fix (AI Studio reported).
- [x] 293 tests, type check and production build passed (AI Studio reported).
- [x] Recover 50 English MP3s without extra TTS spend (artifact exists; permanent integration verification pending).
## Handoff rule
For each task record date, commit, what changed, actual automated/manual results and remaining blockers in PROJECT_STATUS.md. Check off only verified work. Keep unfinished tasks here; do not silently remove them.
