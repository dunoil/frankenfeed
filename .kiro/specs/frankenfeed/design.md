# Design: FrankenFeed

## 1. Architecture
```
Profile (config/subscriptions.json)
        |
 [Source adapters, isolated, parallel]
  rss | github | youtube | hackernews
        |  RawEntry[] + SourceStatus
 [normalize + canonicalize + dedupe]
        |  Item[]
 [score(item, profile, weights, now)]  <- pure
        |  ScoredItem[] (breakdown + reason)
 [rank + top5 + cache write (data/brief-YYYY-MM-DD.json)]
        |
 HTTP/handlers: GET /api/brief, POST /api/refresh
        |
 SPA (src/web)
```
- Node service in TypeScript. Handlers are plain functions `(req) => Response`, wrapped by a small HTTP server and usable as serverless handlers.
- `buildBrief(profile, now, deps)` orchestrates. `deps` injects `fetch` and clock for tests and determinism.
- Scheduled daily refresh calls `buildBrief`. The server also builds lazily when no brief for today exists.

## 2. Source adapters
```ts
interface SourceAdapter {
  type: SourceType;
  fetch(profile: Profile, ctx: {now: Date; http: Http; windowHours?: number; maxTranscripts?: number}): Promise<{items: RawItem[]; status: SourceStatus}>;
}
```
| Source | Endpoint (unauthenticated) | Signals |
|---|---|---|
| rss | user feed URLs, RSS 2.0/Atom parse | none (freshness only) |
| github | `https://github.com/{o}/{r}/releases.atom`; `https://api.github.com/search/repositories?q=topic:X+pushed:>date&sort=stars` | stars |
| youtube | `https://www.youtube.com/feeds/videos.xml?channel_id=ID`; transcript via the public watch page (see below) | transcriptAvailable |
| hackernews | `https://hacker-news.firebaseio.com/v0/topstories.json`, `/item/{id}.json` | points, comments |

All requests go through `http.ts`: timeout 10 s, 2 retries with backoff, generic UA, honor `Retry-After`. Per-feed failures are recorded and do not stop sibling feeds. **YouTube transcript method (settled in task 4.3):** GET `watch?v=ID&hl=en` with the public header `Cookie: CONSENT=YES+1` (without it YouTube redirects to a consent page and no caption tracks are found; verified on the owner's machine, not a credential), read the inline `ytInitialPlayerResponse`, choose a `captionTracks` entry (manual English, auto English, other manual, other auto), GET its `baseUrl` with `fmt=json3` (only https on `*.youtube.com`), join the segments. No Data API, no key, no login. YouTube can answer datacenter IPs with a consent page, 429 or an empty 200 body; each case counts as "transcript unavailable", the item keeps the feed description with `transcript: false`, and the run stops requesting transcripts after a block or two empty answers. Fetches are capped at 10 per run. Fixtures are hand-written to match the documented page structure, not recorded live.

YouTube summary: pick up to 3 highest-scoring sentences by term frequency (deterministic, ties by position), truncated to 400 chars.

## 3. Data model
```ts
type SourceType = 'rss' | 'github' | 'youtube' | 'hn';

interface Item {
  id: string;              // sha1(canonicalUrl), hex first 16
  title: string;
  source: string;          // display name, e.g. "Hacker News", feed title
  sourceType: SourceType;
  sources: {sourceType: SourceType; source: string; url: string}[]; // after merge
  url: string;
  canonicalUrl: string;
  publishedAt: string;     // ISO 8601 UTC
  author?: string;         // author or channel
  summary: string;
  signals: {points?: number; comments?: number; stars?: number; transcript?: boolean; discussionUrl?: string};
}

interface ScoreFactor { name: 'recency'|'sourceWeight'|'interest'|'velocity'; raw: number; value: number; weight: number; contribution: number; detail: string; }
// raw = the underlying measure: recency = age in hours, interest = weighted keyword matches, velocity = signals per hour, sourceWeight = the weight.
// value and contribution are rounded to 6 decimals; the total score is round4(sum of unrounded contributions), so contributions sum to the score within 1e-4.
interface ScoredItem extends Item {
  rank: number;
  score: number;           // sum of contributions, rounded to 4 dp
  breakdown: ScoreFactor[];
  reason: string;
  matchedInterests: string[];
}

interface SourceStatus { sourceType: SourceType; state: 'ok'|'degraded'|'failed'; itemCount: number; errors: string[]; }

interface Brief {
  date: string;            // YYYY-MM-DD UTC
  generatedAt: string;
  formulaVersion: string;
  stale: boolean;
  statuses: SourceStatus[];
  top: string[];           // ids of top 5
  items: ScoredItem[];     // full ranked list
}

interface Profile {
  rss: {url: string; name?: string; weight?: number}[];
  github: {repos: string[]; topics: string[]};
  youtube: {channelId: string; name?: string}[];
  hn: {enabled: boolean; limit: number};
  interests: {keyword: string; weight?: number}[];
  sourceWeights?: Partial<Record<SourceType, number>>;
}
```
`config/subscriptions.example.json` contains example public subscriptions only. Cache files: `data/brief-YYYY-MM-DD.json`, written to a temp file then renamed (atomic).

## 4. Normalization and dedupe
- canonicalUrl: lowercase scheme/host, strip `www.`, fragment, default ports, trailing slash, tracking params (`utm_*`, `ref`, `fbclid`, `gclid`, `mc_*`), sort query params. HN items with an external URL use that URL and keep `discussionUrl`; Ask HN items use the HN item URL.
- Implemented in `src/server/normalize.ts`. Output is independent of input order and sorted by canonicalUrl. Entries with an invalid URL, empty title or invalid date are dropped. `www.` is removed from the host; the scheme is kept (http and https stay distinct).
- Dedupe by canonicalUrl. Merge: earliest `publishedAt`, max of numeric signals, concatenated `sources`, longest non-empty summary, title from the highest sourceWeight source.

## 5. Ranking design
Pure function, formula version `1.1.0`. All factor values are in [0,1].

```
score = round4( wR*recency + wS*sourceWeight + wI*interest + wV*velocity )
default weights: wR=0.35, wS=0.15, wI=0.30, wV=0.20  (sum 1.0, in scoring.config.json)
```
- **recency** = `0.5 ^ (ageHours / halfLife)`, halfLife = 12 h, `ageHours = max(0, (now - publishedAt)/3600000)`. 
- **sourceWeight** = per-feed weight, else per-type default, clamped to [0,1]. Defaults: rss 0.7, github 0.8, youtube 0.6, hn 0.7. Profile can override.
- **interest** = `min(1, sum(weight_k for matched keywords) / 2)`. Keyword match is case-insensitive whole-word in title + summary (title matches count fully, summary-only matches count 0.5). Keyword weight default 1.
- **velocity** (shown in the UI as Popularity). Two measures, one log scale each:
  - HN: `raw = (points + 2*comments) / ageH`, `ageH = max(ageHours, 1)`; `velocity = min(1, log10(1 + raw) / log10(1 + 100))` (a rate of 100 per hour saturates).
  - GitHub: `raw = stars` (total stars) for repos, 0 for releases; `velocity = min(1, log10(1 + stars) / log10(1 + 20000))`.
  - others: 0
  - Changed 29 Nov 2026 (formula 1.1.0, pre-submission QA): GitHub used to share the HN per-hour saturation (cap 100), so any repo with 100+ stars scored the full 0.20 and the top of the live brief was a GitHub list. Total stars now differentiate trending repos.
- Breakdown stores `value`, `weight`, `contribution = value*weight` per factor. `score` = sum of contributions rounded to 4 dp.
- **Window**: before scoring, items older than `windowHours` (48) or dated more than 1 h in the future are dropped (`rankItems`).
- **Per-feed weight**: an RSS item uses the `weight` of the subscription whose `name` equals the item's source; a merged item uses the highest weight among its sources.
- **Popularity measure**: HN signals per hour, or GitHub total stars, whichever branch applies; items with no signals score 0.
- **Interest**: keywords match whole words, case-insensitively (Unicode letters and digits as word characters).
- **Order**: score desc, publishedAt desc, canonicalUrl asc (code-unit comparison). Rank is 1-based. Top 5 = first 5.
- No randomness, no network, `now` = `generatedAt` passed in.

### Reason generation (pure)
1. Take factors with contribution > 0, sort by contribution desc (ties by fixed order: recency, interest, velocity, sourceWeight), keep the top 3. A factor with nothing to say (interest without a match, velocity without signals) is skipped.
2. Render each with a fixed template from its detail:
   - recency: `Published {n}h ago` (`{n}m` under 1 h, `{n}d` over 48 h)
   - interest: `matches your interest in {k1, k2}`
   - velocity: `{comments} HN comments` / `{points} HN points` / `{stars} stars`
   - sourceWeight: `from {source}`
3. Render the selected parts in a fixed order (recency, interest, velocity, source) and join with ", ", capitalizing the first letter. Example: "Published 2h ago, matches your interest in rust, 180 HN comments".
4. Fallback when fewer than two parts: add `Published {age}` if missing and `from {source}`.

## 6. Interfaces
Code: `src/server/handlers/` (`app.ts`, `limiter.ts`, `schedule.ts`, `respond.ts`), `src/server/server.ts`, `src/server/main.ts`.
- `GET /api/brief` (also `HEAD`) returns `Brief`: today's cached brief, or builds it. `?date=YYYY-MM-DD` returns a cached past brief: 400 for a malformed or impossible date, 404 when none is cached. Other methods: 405 with `Allow`. Unexpected errors return a generic 500 (`{"error": ...}`) and log the detail server-side.
- `POST /api/refresh` forces a rebuild. A request whose `Origin` header differs from the request host gets 403. At most one refresh per 10 minutes: the limiter counts every attempt (failed ones too) and today's non-stale cached brief's `generatedAt`; a blocked call gets 429 with `Retry-After` in seconds. A refresh where every source fails serves the previous brief marked `stale` (see 7b).
- Scheduled handler `createDailyHandler` forces a rebuild; `scheduleDaily` runs it every day at `FRANKENFEED_DAILY_UTC_HOUR` (default 06:00 UTC) with an unref'd timer. A failing run is logged and the next day is still scheduled.
- `createAppServer({api, staticDir})` is a plain `node:http` server: `/api/*` goes to the router, everything else is static files from `dist/web` (path-traversal safe, SPA fallback for extensionless paths, long cache for `/assets/`). Every response carries a CSP (`default-src 'self'`, no inline script or style), `nosniff`, `no-referrer` and `X-Frame-Options: DENY`.
- Entry point `src/server/main.ts` (`npm start`). Settings come from non-secret environment variables only: `PORT`, `HOST`, `FRANKENFEED_PROFILE`, `FRANKENFEED_DATA_DIR`, `FRANKENFEED_STATIC_DIR`, `FRANKENFEED_DAILY_UTC_HOUR`. The profile defaults to `config/subscriptions.json` (gitignored, the user's own list) and falls back to `config/subscriptions.example.json`.
- No auth, no keys. The API is same-origin only (no CORS headers).

## 7. Frontend
Code: `src/web/` (`index.html`, `main.ts` wiring, `render.ts` DOM builders, `view.ts` pure helpers, `styles.css`, `public/theme-init.js`).
- Single page: header (brief date and generation time, refresh button, theme toggle), banners, "Top 5 for today" cards, "Everything, ranked" (a closed `<details>`; its list is built on first open to keep first paint fast), source status footer with formula version.
- Item card: rank, title linking to the original (`rel="noopener noreferrer"`, new tab, http(s) only), source badge, relative time, host, reason line ("Why it ranks"), summary on top-5 cards, a Hacker News discussion link when present, and a "Score breakdown" `<details>` with a table (factor, detail, value, weight, points, total).
- Theme via CSS variables. The OS preference applies unless the user chose a theme; the choice is saved in `localStorage` (`ff-theme`) and applied before first paint by `theme-init.js` (an external script, so the CSP needs no inline script).
- All feed-derived text is set with `createTextNode`/`textContent`; there is no HTML-string rendering anywhere (a test scans `src/web`). Links with other schemes (`javascript:`, `data:`) are not rendered as links.
- Banners (R10.8, R7.4): stale (previous brief shown), failed (every source failed), empty (nothing in the window), degraded (some sources failed or degraded).
- Accessibility: skip link, landmarks, one `h1` and ordered headings, `:focus-visible` outlines, 44px buttons, `aria-live` status region for refresh results, `aria-busy` while loading, reduced-motion support, status shown as text and not by color alone. A test computes WCAG contrast for every text/background pair in the light and dark palettes (all at least 4.5:1).
- Refresh errors: 429 shows "try again in about N minutes"; other failures keep the shown brief.

## 7b. Brief orchestration and cache (`src/server/brief.ts`, `src/server/cache.ts`)
- `buildBrief(profile, {http, scoring, now, adapters})` reads the clock once, runs all adapters with `Promise.allSettled`, turns a throwing adapter into a `failed` status, normalizes, ranks and returns the `Brief`. Statuses are listed in the fixed order rss, github, youtube, hn.
- `createFileCache(dir)`: one `brief-YYYY-MM-DD.json` per UTC date. Writes go to a temp file in the same directory and are renamed into place. Corrupt or mismatched files read as missing. Dates are validated before building a path.
- `createBriefService(deps, cache).getBrief(profile, {force})`:
  1. Not forced and today's brief is cached: return it without fetching sources.
  2. Otherwise build. Concurrent calls share one in-flight build.
  3. If at least one source did not fail: write the cache and return the brief.
  4. If every source failed and any earlier brief exists: return that brief with `stale: true`; the cache file is not touched.
  5. If every source failed and nothing is cached: return the empty failed brief without caching it, so the next call retries.

## 8. Error handling
Adapters never throw to the orchestrator; they return statuses. Orchestrator uses `Promise.allSettled`. Total failure keeps the previous cached Brief and marks `stale`.

## 9. Testing
Vitest unit tests with fixtures: canonicalization, dedupe merge, scoring determinism (same inputs give identical output, shuffled input gives identical order), tie-breaking, reason templates, adapter parsing and failure isolation. No live network in tests.

## 10. Security and privacy
No secrets anywhere. Escape or `textContent` all feed text. Only fetch http(s) URLs the user subscribed to or known public endpoints, and block private/loopback IP targets for user-supplied feed URLs.
