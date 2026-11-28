# Tech

## Stack
- Language: TypeScript on Node.js (current LTS), ES modules.
- Backend: small Node service with serverless-style handlers (`fetch`/normalize/score/cache), thin HTTP wrapper serving `GET /api/brief` and `POST /api/refresh`.
- Frontend: single-page web app (Vite + vanilla TypeScript or a light framework), CSS variables for dark and light themes, no CSS framework required.
- Tests: Vitest. Unit tests use recorded fixtures, never live network.
- Cache: JSON files under `data/` (gitignored runtime output), keyed by date.

## Hard rules: free public sources only
- Only free, unauthenticated public feeds and APIs:
  - RSS/Atom: user-supplied feed URLs.
  - GitHub: public releases Atom feeds (`github.com/{owner}/{repo}/releases.atom`) and the unauthenticated REST search API for trending-style queries. Respect the unauthenticated rate limit and degrade gracefully.
  - YouTube: channel Atom feeds (`youtube.com/feeds/videos.xml?channel_id=`) plus public caption/transcript retrieval. No YouTube Data API.
  - Hacker News: `https://hacker-news.firebaseio.com/v0/` (top stories, item details).
- No paid services.
- NO API keys, tokens, passwords or secrets anywhere: not in code, config, fixtures, docs, env files or CI. Do not add `.env` usage for secrets. If a source needs a key, drop the source.
- Identify requests with a generic User-Agent, set timeouts, and honor `429`/`Retry-After`.

## Determinism and reproducibility
- Ranking is a pure function: `score(item, profile, weights, now)`. Same inputs give the same output.
- `now` is passed in explicitly (the brief's `generatedAt`). Never call `Date.now()` inside scoring.
- No randomness and no ML or LLM calls in ranking.
- Weights and formula live in one versioned config (`scoring.config.json`). The brief records `formulaVersion`.
- Tie-break order: total score desc, then publishedAt desc, then canonical URL asc (code-unit comparison).
- Round scores to 4 decimals before comparing. Store the breakdown per item.
- Reason text is generated from the breakdown by a pure function with fixed templates.

## Error handling
- Each source adapter runs in isolation and returns `{items, error?}`. One failing source never fails the brief; the brief lists per-source status.

## Runtime notes
- Node 22.18 or newer runs the TypeScript sources directly (`npm start` uses `node src/server/main.ts`), so source files use `.ts` import extensions, `import type` for types, and no enums, namespaces or constructor parameter properties.
- Only non-secret environment variables are read (`PORT`, `HOST`, `FRANKENFEED_*`). `npm run check:rules` fails the build if a secret-named variable is read, a key or token appears in the repo, or `.kiro/` is ignored.
