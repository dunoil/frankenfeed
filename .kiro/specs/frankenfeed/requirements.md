# Requirements: FrankenFeed

## Introduction
FrankenFeed builds one ranked daily brief from four free public sources (RSS/Atom, GitHub, YouTube transcripts, Hacker News). Ranking is deterministic and every item has a human-readable reason. The brief is shown in a single-page web app. No paid services, no API keys.

## Glossary
- **Item**: a normalized entry from any source.
- **Brief**: the ranked list of Items for one day, plus metadata.
- **Profile**: the user's subscriptions, interests and source weights.
- **Breakdown**: stored per-factor score contributions for an Item.

## Requirements

### R1. Subscriptions and privacy
**User story:** As a user, I want to manage my own subscription list, so that the brief reflects only what I follow.

1. THE System SHALL read subscriptions (RSS/Atom URLs, GitHub repos and topics, YouTube channel IDs, interest keywords) from a user-owned Profile.
2. THE System SHALL NOT send the Profile to any third party except by requesting the public URLs it names.
3. THE System SHALL NOT require an account, login or API key.
4. IF a subscription entry is malformed, THEN THE System SHALL skip it, report it in the brief's source status and continue.

### R2. RSS/Atom ingestion
1. WHEN a refresh runs, THE System SHALL fetch each subscribed RSS/Atom feed and parse RSS 2.0 and Atom entries.
2. WHEN an entry lacks a publish date, THE System SHALL use the feed's updated date, or else exclude the entry.
3. THE System SHALL only include entries published within the configured window (default 48 hours).

### R3. GitHub ingestion
1. WHEN a refresh runs, THE System SHALL fetch public releases for subscribed repos from `releases.atom` without authentication.
2. WHEN the Profile lists topics or languages, THE System SHALL fetch trending-style repos via the unauthenticated public GitHub search API (recently created or pushed, ordered by stars).
3. IF GitHub returns a rate-limit response, THEN THE System SHALL stop GitHub requests for that run and mark the source `degraded`.
4. THE System SHALL record stars (when available) as a raw signal.

### R4. YouTube transcript ingestion
1. WHEN a refresh runs, THE System SHALL read each subscribed channel's public Atom feed and select videos within the window.
2. THE System SHALL retrieve each video's public transcript or captions without the YouTube Data API or any key.
3. THE System SHALL produce a short extractive summary (max 400 characters) from the transcript.
4. IF a transcript is unavailable, THEN THE System SHALL keep the item with the video description as summary and flag `transcript: false`.
5. THE System SHALL cap transcript fetches per run (default 10) to stay polite.

### R5. Hacker News ingestion
1. WHEN a refresh runs, THE System SHALL fetch top story IDs and item details from the public HN Firebase API.
2. THE System SHALL record score and comment count (`descendants`) as raw signals, plus the HN discussion URL.
3. THE System SHALL limit to the top N stories (default 60).

### R6. Normalization and deduplication
1. THE System SHALL convert every source entry into an Item with: id, title, source, sourceType (`rss`|`github`|`youtube`|`hn`), url, canonicalUrl, publishedAt, author/channel, summary, and raw signals.
2. THE System SHALL derive canonicalUrl by lowercasing scheme and host, removing fragments, tracking parameters (`utm_*`, `ref`, `fbclid`, `gclid`), default ports and trailing slashes, and sorting remaining query parameters.
3. WHEN two Items share a canonicalUrl, THE System SHALL merge them into one Item, keeping the earliest publishedAt, the union of raw signals and all contributing sources.
4. THE System SHALL generate the same id for the same canonicalUrl.

### R7. Per-source error handling
1. THE System SHALL fetch every source in isolation with a timeout (default 10 s) and at most 2 retries.
2. IF a source or single feed fails, THEN THE System SHALL still build the brief from the remaining sources.
3. THE Brief SHALL include per-source status (`ok`|`degraded`|`failed`) with an error message and item count.
4. IF all sources fail and a previous Brief exists, THEN THE System SHALL serve the previous Brief marked `stale`.

### R8. Deterministic ranking
1. THE System SHALL compute each Item's score with the fixed formula in design.md, using recency, source weight, interest match and discussion velocity.
2. WHEN given identical Items, Profile, weights and `now`, THE System SHALL produce identical scores and order.
3. THE System SHALL order Items by score desc, then publishedAt desc, then canonicalUrl asc.
4. THE System SHALL NOT use randomness, network calls, or ML/LLM models in scoring.
5. THE System SHALL record `formulaVersion` and `generatedAt` in the Brief.

### R9. Score breakdown and reasons
1. THE System SHALL store, for every ranked Item, the per-factor values, weights and contributions that sum to the total score.
2. THE System SHALL generate a reason for EVERY ranked Item from its top contributing factors (up to 3), e.g. "Published 2h ago, matches your interest in rust, 180 HN comments".
3. THE reason SHALL be derived only from the stored breakdown and Item data, and be identical across runs with identical inputs.
4. IF an Item has no matched interest or signal, THEN THE reason SHALL still state at least recency and source.

### R10. Daily brief web UI
1. THE UI SHALL be a single-page web app that loads the current Brief from the backend.
2. THE UI SHALL show the top 5 Items first, each with title, source, reason and a link to the original (opens the original URL).
3. THE UI SHALL show the full ranked list below the top 5, with the same fields and rank number.
4. THE UI SHALL let the user expand an Item to see its score breakdown.
5. THE UI SHALL support dark and light themes, defaulting to the OS preference and persisting the user's choice.
6. THE UI SHALL render the top 5 within 2 seconds on a cached Brief and be keyboard accessible with sufficient contrast.
7. THE UI SHALL show brief date, generation time, and per-source status (including failed sources).
8. IF the Brief is stale or empty, THEN THE UI SHALL say so clearly.

### R11. Daily refresh and caching
1. THE System SHALL cache each Brief keyed by UTC date.
2. WHEN a Brief for today exists, THE System SHALL serve it without refetching sources.
3. WHEN no Brief for today exists, or a refresh is requested, THE System SHALL build a new Brief and replace the cache atomically.
4. THE System SHALL support a scheduled daily refresh (cron or scheduled handler) and a manual refresh, rate-limited to once per 10 minutes.
5. IF a refresh fails entirely, THEN THE System SHALL keep the previous cached Brief.

### R12. Constraints
1. THE System SHALL use only free, unauthenticated public sources.
2. THE repository, code, config, fixtures and docs SHALL contain no API keys, tokens or secrets.
3. THE System SHALL send a generic User-Agent and respect `429`/`Retry-After`.
4. THE repository SHALL keep `.kiro/` committed and not gitignored.
