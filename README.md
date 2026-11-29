# FrankenFeed — Kiroween 2026

Live: https://frankenfeed.onrender.com

Personal intelligence briefing app (Frankenstein category) for the Kiroween 2026 hackathon (AWS, Devpost, $100K+).

## The moment

You open FrankenFeed in the morning. In 60 seconds you know the five things that matter today across everything you follow, and why each one made the cut. No doomscroll, no 40 open tabs, one ranked daily brief.

## What it does

FrankenFeed stitches live signals into one ranked daily brief:

- **RSS feeds** the user subscribes to (tech news, blogs, release notes)
- **GitHub activity** (releases and trending repos in the user's areas)
- **YouTube videos** (new videos from subscribed channels; the summary uses the transcript when YouTube serves one, otherwise the video description)
- **Hacker News** (top stories, with discussion signal)

Every item is scored and ranked with a transparent reason (recency, source weight, user interest match, popularity). Every brief shows its sources and links back to them.

## Stack

- Frontend: single-page web app, fast and readable, dark and light themes
- Backend: small Node HTTP service that fetches, normalizes, scores, and caches the daily brief
- No paid services. All sources are free public feeds and APIs. No API keys in the repo.
- Built with Kiro: the spec (requirements, design, tasks) and steering files live in `.kiro/` at the repo root (NOT gitignored, per contest rules). Agent hooks and an MCP fetch server config were added during pre-submission hardening; see [`docs/KIRO_USAGE.md`](docs/KIRO_USAGE.md).

## Quick start

Requires Node.js 22.18 or newer.

```bash
npm install
npm run build        # builds the web app into dist/web
npm start            # http://127.0.0.1:8787
```

The first request builds today's brief from the public sources and caches it in `data/`. Later requests that day are served from the cache.

For frontend work, run `npm start` in one terminal and `npm run dev` in another (Vite proxies `/api` to the server).

## Your subscriptions

The brief is built from your own list. Copy the example and edit it:

```bash
cp config/subscriptions.example.json config/subscriptions.json
```

`config/subscriptions.json` is gitignored, so your list stays on your machine. Without it, the app uses the example list.

| Field | Meaning |
|---|---|
| `rss` | `{ "url", "name"?, "weight"? }` feeds (RSS or Atom). `weight` is 0 to 1. |
| `github.repos` | `owner/repo` names whose public releases you want. |
| `github.topics` | Topics to search for recently created, recently pushed, most-starred repos. |
| `youtube` | `{ "channelId", "name"? }`. The channel ID starts with `UC` and has 24 characters. |
| `hn` | `{ "enabled", "limit" }`, top stories to read (1 to 100). |
| `interests` | `{ "keyword", "weight"? }` words that raise an item's rank when they appear in the title or summary. |
| `sourceWeights` | Optional 0 to 1 weight per source type (`rss`, `github`, `youtube`, `hn`). |

Entries that are malformed are skipped and logged. There are no API keys or tokens anywhere in the app; every source is a free public feed or API.

### Settings

All optional, none secret:

| Variable | Default |
|---|---|
| `PORT` | `8787` |
| `HOST` | `127.0.0.1` (`0.0.0.0` when `PORT` is set) |
| `FRANKENFEED_PROFILE` | `config/subscriptions.json`, else the example file |
| `FRANKENFEED_DATA_DIR` | `data` |
| `FRANKENFEED_STATIC_DIR` | `dist/web` |
| `FRANKENFEED_DAILY_UTC_HOUR` | `6` (the scheduled daily refresh) |

## API

- `GET /api/brief` returns today's brief. `?date=YYYY-MM-DD` returns a cached earlier brief.
- `POST /api/refresh` rebuilds the brief, at most once every 10 minutes (otherwise `429` with `Retry-After`).

## How ranking works

Each item gets a score from four factors, with fixed weights (formula version 1.1.0):

```
score = 0.35 * recency + 0.15 * source weight + 0.30 * interest match + 0.20 * popularity
```

Recency halves every 12 hours. Interest counts your keywords in the title (full) or summary (half). Popularity is discussion per hour on Hacker News (points plus twice the comments, saturating at 100 per hour), or total stars for GitHub repos (log scale, saturating at 20,000 stars). Formula 1.1.0 changed the GitHub side: it used to share the per-hour saturation, which made every trending repo score the full 0.20 and the top of the brief a GitHub list; total stars now differentiate trending repos. Ties break by newer publish time, then by URL. Same inputs always give the same order, and every item shows the top factors as a reason, such as "Published 2h ago, matches your interest in rust, 180 HN comments". The full breakdown is stored with each item and shown under "Score breakdown". The weights live in `src/server/scoring/scoring.config.json`.

## Known limits

- YouTube may refuse transcript requests from some networks (consent pages, rate limits, empty answers). Those videos keep their description as the summary, and transcript fetching stops for that run.
- GitHub's unauthenticated API allows few requests per hour. When it is exhausted, the GitHub source is marked degraded and the rest of the brief is unaffected.
- If every source fails, the previous brief is shown with a "stale" banner.
- The cache is a folder of JSON files. On a host with an ephemeral disk, the brief is rebuilt after a restart.
- The deployed demo runs the example profile above; clone the repo and edit `config/subscriptions.json` to use your own list. The full ranked list is a compact index (title plus reason); the top 5 cards carry the summaries.
- The deployed host is Render's free tier: the instance sleeps after about 15 minutes idle, so the first request after idle takes longer, and the in-process 06:00 UTC daily refresh is missed while it sleeps. The brief rebuilds on the first request after a restart or wake.
- Demo video: https://www.youtube.com/watch?v=rLEu8jLVZRs (recorded 28 Nov 2026, 85.80 s; scores in it change as the live brief refreshes).

## Development

```bash
npm test             # Vitest, no live network (fixtures only)
npm run typecheck
npm run check:rules  # no secrets, no env files, .kiro/ tracked and not ignored
```

More: [`docs/KIRO_USAGE.md`](docs/KIRO_USAGE.md) (how Kiro was used), [`docs/DEMO_NOTES.md`](docs/DEMO_NOTES.md) (demo video notes), and the spec in [`.kiro/specs/frankenfeed/`](.kiro/specs/frankenfeed/).

## Deployment

The live app runs on Render (free tier, Singapore, Node 24), auto-deployed from `master`. The exact settings are recorded in [`render.yaml`](render.yaml): build command `npm install --include=dev && npm run build`, start command `npm start`, `NODE_VERSION=24`. The service was created from the Render dashboard with those same values, so `render.yaml` documents it; do not connect it as a Blueprint without first deleting the dashboard service, or you will create a second one.

## Contest rules that shape this repo

- Submission deadline: 4 Dec 2026 14:00 PT (5 Dec 06:00 WITA)
- Public GitHub repo with a detectable open-source license
- Working app URL, text description, public YouTube demo under 3 minutes
- Detailed Kiro usage write-up
- `/.kiro` directory at the repo root, NOT gitignored (disqualification risk if missing)

## Status

- 28 Nov 2026: credits redeemed and verified (4,000 available). Spec written; tasks 1 to 10 implemented and documented.
- 28 Nov 2026 23:42 WITA: deployed to Render (free tier, Singapore) at https://frankenfeed.onrender.com.
- 29 Nov 2026: pre-submission hardening (formula 1.1.0, hooks, MCP config, property tests, live smoke test). Demo video ready (85.80 s, judged 90/100); uploaded to public YouTube 29 Nov 2026: https://www.youtube.com/watch?v=rLEu8jLVZRs. Submitted to Devpost 29 Nov 2026: https://devpost.com/software/frankenfeed.
