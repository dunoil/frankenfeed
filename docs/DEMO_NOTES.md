# FrankenFeed demo video: as-built notes

File: `demo/frankenfeed-demo.mp4` (final v6r5 rebuild, 28 Nov 2026).

- Duration: 85.80 s (1:26), 1920x1080, 25 fps, H.264 + AAC, 37,627,423 bytes, SHA-256 21a6cd6c1a56a658f2150bfecc6fe22571bb91226f2404a247861c5811852243
- Loudness: -14.93 LUFS integrated, true peak -1.19 dB, LRA 5.00
- Voice: 15 lines, 148 words, 158.8 wpm (140-175 range), real sentence pauses, no tempo fitting (1.00x). Free built-in TTS only, voice avocado_v2:vdc_13453 (Steady Blanket).
- Music: original synthesized ambient pad (C-Am-F-G sine chords, no samples), bed about 18 dB under the voice.
- Captions: `demo/captions.ass`, 18 entries, DejaVu Sans 24 pt, white with black outline, semi-transparent (25%) black box, bottom center. Line-start frames viewed and in sync.
- Judge: round 5 verdict READY 90/100. Remaining minors are non-blocking (see below).

## What it shows

Real screen recordings of the live app at https://frankenfeed.onrender.com (Render re-shoot), plus local re-shoots where the live app could not show a point:

1. The app loading, the Refresh click, regeneration, and a fresh brief.
2. Scrolling the top 5 cards: rank, score, source, reason, link, and the score breakdown (four factors, including Popularity).
3. Opening a ranked repo page on GitHub.
4. The full ranked list.
5. Dark theme, Tab focus, and light theme.
6. The Sources footer with all four source statuses.
7. The terminal test run (`npm test` passing).
8. The `.kiro` folder, the spec folder, and the ticked `tasks.md`.
9. The steering file `product.md` (local render, disclosed below).
10. End card with the app URL.

The narration uses the current wording throughout: the fourth scoring factor is **Popularity**, and YouTube videos are summarized from the **transcript when YouTube serves one, otherwise the video description**. Scores in the video change as the live brief refreshes; the video was recorded 28 Nov 2026.

## Judge round 5: READY 90/100

Remaining minors, all non-blocking:

- Motion regressed slightly from the 1.05 zoom cap.
- The footer dedupe tail is partly covered by the caption box.
- The Refresh click is invisible (the click itself is not shown, only the result).
- The caption box covers one content line in one shot.
- The failure-handling story is tell-don't-show (the degraded-source banner is described, not shown failing live).
- The steering shot is a local render, not a recording of the live app.
- The terminal tail freezes for about 2 seconds.

## Things not to claim

- Do not claim YouTube transcripts work for every video. They are blocked from some networks (including the datacenter IPs the demo host and Render use); the app falls back to the description and says so.
- Do not claim the demo shows a live YouTube transcript. It shows a video summarized from its description.
- Do not claim the Kiro CLI built any part of the app. The CLI account was suspended on 28 Nov 2026 (support case 179587812400738); the build ran in Kiro Web, and the video and the pre-submission hardening were done outside Kiro. See `docs/KIRO_USAGE.md`.
- Do not claim the steering shot is a live recording. It is a local render.
- Do not show or mention any key or token. There are none.

## Build history

Full QA log in `demo/QA-NOTES.md` (rounds 1 to 5: 58, 68, 76, 84, 90). The edit script is `demo/edit_plan.py`; the recordings are Playwright captures of the live app. Earlier rebuilds (v1 to v5) are documented in QA-NOTES and kept as history.
