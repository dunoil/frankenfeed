# Structure

## Where things live
- `.kiro/specs/frankenfeed/`: `requirements.md`, `design.md`, `tasks.md`.
- `.kiro/steering/`: `product.md`, `tech.md`, `structure.md`.
- `.kiro/` must stay committed and never be gitignored (contest rule).

## Planned repo layout
```
.kiro/                  specs, steering, hooks
src/
  server/
    sources/            rss.ts, github.ts, youtube.ts, hackernews.ts (one adapter each)
    normalize.ts        raw -> Item, canonical URL, dedupe
    scoring/            score.ts, reason.ts, scoring.config.json
    brief.ts            build + cache the daily brief
    handlers/           app.ts (brief, refresh, daily, router), limiter.ts, schedule.ts, respond.ts
    server.ts, main.ts  node:http wrapper with static files; `npm start` entry
    cache.ts, config.ts file cache; profile and scoring-config loaders
    http.ts             fetch helper: timeout, retry, User-Agent, private-IP block
  web/                  index.html, main.ts, render.ts, view.ts, styles.css, public/theme-init.js
  shared/types.ts       Item, ScoreBreakdown, Brief, Profile
config/subscriptions.example.json   user's own list (no secrets)
test/                   unit tests, fakedom.ts, helpers.ts and fixtures/
scripts/check-rules.ts  secrets, env-file and .kiro/ check (npm run check:rules)
docs/                   KIRO_USAGE.md, DEMO_NOTES.md
data/                   runtime cache (gitignored)
```

## Conventions
- Files: kebab-case or lowercase single words; types PascalCase; functions camelCase.
- One adapter per source, all implementing `SourceAdapter`.
- Pure logic (normalize, score, reason) has no I/O and is unit tested.
- Dates are ISO 8601 UTC strings. Brief date key is `YYYY-MM-DD` (UTC).
- Tasks reference requirement IDs (e.g. `R4.2`).
- Commit messages: short imperative summary.
