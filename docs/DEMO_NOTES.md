# Demo video notes

Contest limits: public YouTube video, under 3 minutes. Aim for 2:40 so there is slack.

## Before recording

1. Open the deployed app (or `npm start` locally) and press Refresh once, so the brief is fresh and the source footer is populated.
2. Check the footer. If a source shows `failed` or `degraded` because of network limits, say so on camera instead of hiding it: it is part of the story.
3. Run `npm test` and `npm run check:rules` and leave the green output in a terminal window.
4. Close tabs and windows that show personal information. The README has an "Accounts" section with an email address and account IDs; do not scroll to it on camera.
5. Use a 1080p window, browser zoom 110 to 125 percent, and test the light and dark themes once.

## Script (about 2:40)

| Time | Show | Say |
|---|---|---|
| 0:00 to 0:15 | The app, top of the page | "Every morning I used to open forty tabs. FrankenFeed stitches RSS, GitHub, YouTube transcripts and Hacker News into one ranked brief." |
| 0:15 to 1:00 | Top 5 cards, scroll slowly | "Five things, sixty seconds. Each card says why it ranks: how fresh it is, whether it matches my interests, how much discussion it has." Open one link to show it goes to the original. |
| 1:00 to 1:40 | Open "Score breakdown" on one card, then the full ranked list | "No black box. The score is a fixed formula: recency, source weight, interest match, discussion velocity. Same inputs always give the same order. The breakdown is stored with every item." |
| 1:40 to 2:00 | Theme toggle, then keyboard Tab through a card | "Dark and light themes, keyboard friendly." |
| 2:00 to 2:20 | Source footer | "Sources fail sometimes. Each source runs on its own, one failure never breaks the brief, and if everything fails you still see yesterday's brief marked stale." |
| 2:20 to 2:40 | Repo: `.kiro/specs/frankenfeed/` and `.kiro/steering/` | "I built it with Kiro: requirements, design and a task list as a spec, then steering files for product, tech and structure. Free public sources only, no API keys anywhere." |

## Shots worth capturing

- The `.kiro` folder at the repo root on GitHub (the contest requires it).
- `tasks.md` with the ticked tasks.
- The test run output (all green).

## Things not to claim

- Do not say transcripts always work. They depend on YouTube answering the request; the app falls back to the video description.
- Do not show or mention any key or token. There are none.
