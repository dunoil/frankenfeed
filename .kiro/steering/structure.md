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
    handlers/           brief.ts, refresh.ts (serverless-style)
    http.ts             fetch helper: timeout, retry, User-Agent
  web/                  index.html, main.ts, styles.css, components
  shared/types.ts       Item, ScoreBreakdown, Brief, Profile
config/subscriptions.example.json   user's own list (no secrets)
test/                   unit tests and fixtures/
data/                   runtime cache (gitignored)
```

## Conventions
- Files: kebab-case or lowercase single words; types PascalCase; functions camelCase.
- One adapter per source, all implementing `SourceAdapter`.
- Pure logic (normalize, score, reason) has no I/O and is unit tested.
- Dates are ISO 8601 UTC strings. Brief date key is `YYYY-MM-DD` (UTC).
- Tasks reference requirement IDs (e.g. `R4.2`).
- Commit messages: short imperative summary.
