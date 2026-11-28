# Structure

## Where things live
- `.kiro/specs/frankenfeed/`: `requirements.md`, `design.md`, `tasks.md`.
- `.kiro/steering/`: `product.md`, `tech.md`, `structure.md`.
- `.kiro/hooks/`: agent hook definitions (v1 JSON). `test-on-save.json` runs the scoring and property tests when scoring, adapter or config files change, and the full suite plus typecheck plus rules check after each spec task.
- `.kiro/settings/mcp.json`: MCP server config. One server, `fetch` (`@wordbricks/fetch-mcp` 1.3.0 via npx), so a Kiro agent can fetch a live source page while debugging an adapter. The official `@modelcontextprotocol/server-fetch` package is no longer on the npm registry (404 on 29 Nov 2026), so the config uses this verified replacement; the server answered an MCP initialize handshake on this machine.
- `.kiro/` must stay committed and never be gitignored (contest rule).

## Planned repo layout
```
.kiro/                  specs, steering, hooks, settings
  hooks/                 test-on-save.json (v1 hook definitions)
  settings/              mcp.json (fetch MCP server)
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
