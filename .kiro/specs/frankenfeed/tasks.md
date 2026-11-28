# Implementation Plan: FrankenFeed

This plan is to be executed later. Each task lists the requirements it satisfies.

- [ ] 1. Project scaffold
  - Create `package.json`, TypeScript config, Vitest, Vite, folder layout from structure.md; keep `.kiro/` tracked.
  - _Requirements: R12.1, R12.2, R12.4_

- [ ] 2. Shared types and config
  - [ ] 2.1 Define `Item`, `ScoreFactor`, `ScoredItem`, `SourceStatus`, `Brief`, `Profile` in `src/shared/types.ts`.
    - _Requirements: R6.1, R9.1_
  - [ ] 2.2 Add `config/subscriptions.example.json` and a Profile loader with validation that skips malformed entries.
    - _Requirements: R1.1, R1.3, R1.4_
  - [ ] 2.3 Add `scoring.config.json` (weights, half-life, defaults, formulaVersion).
    - _Requirements: R8.1, R8.5_

- [ ] 3. HTTP helper
  - Timeout, 2 retries with backoff, generic User-Agent, `Retry-After` handling, private-IP blocking for user URLs.
  - _Requirements: R7.1, R12.3, R1.2_

- [ ] 4. Source adapters (each with fixtures and parsing tests)
  - [ ] 4.1 RSS/Atom adapter with date fallback and window filter.
    - _Requirements: R2.1, R2.2, R2.3_
  - [ ] 4.2 GitHub adapter: releases.atom, unauthenticated search, rate-limit degrade.
    - _Requirements: R3.1, R3.2, R3.3, R3.4_
  - [ ] 4.3 YouTube adapter: channel feed, public transcript fetch, extractive summary, transcript cap and fallback.
    - _Requirements: R4.1, R4.2, R4.3, R4.4, R4.5_
  - [ ] 4.4 Hacker News adapter: top stories, points, comments, discussion URL.
    - _Requirements: R5.1, R5.2, R5.3_

- [ ] 5. Normalization and dedupe
  - [ ] 5.1 `canonicalizeUrl` and stable id generation.
    - _Requirements: R6.2, R6.4_
  - [ ] 5.2 Dedupe and merge logic.
    - _Requirements: R6.1, R6.3_
  - [ ]* 5.3 Unit tests for canonicalization and merge.
    - _Requirements: R6.2, R6.3_

- [ ] 6. Deterministic scoring
  - [ ] 6.1 Implement recency, sourceWeight, interest, velocity and total score as pure functions.
    - _Requirements: R8.1, R8.2, R8.4_
  - [ ] 6.2 Implement ordering and tie-breaking, ranks and top 5.
    - _Requirements: R8.3_
  - [ ] 6.3 Store per-item breakdown.
    - _Requirements: R9.1_
  - [ ] 6.4 Implement reason generator from the breakdown with fixed templates and fallback.
    - _Requirements: R9.2, R9.3, R9.4_
  - [ ]* 6.5 Determinism tests: repeat runs, shuffled input, ties, reason snapshots.
    - _Requirements: R8.2, R8.3, R9.3_

- [ ] 7. Brief orchestration and cache
  - [ ] 7.1 `buildBrief` with isolated adapters via `Promise.allSettled` and per-source statuses.
    - _Requirements: R7.2, R7.3, R8.5_
  - [ ] 7.2 Atomic date-keyed cache, serve-today logic, stale fallback.
    - _Requirements: R7.4, R11.1, R11.2, R11.3, R11.5_

- [ ] 8. API handlers and scheduling
  - `GET /api/brief`, `POST /api/refresh` with 10-minute rate limit, scheduled daily handler, small HTTP server wrapper.
  - _Requirements: R11.2, R11.3, R11.4_

- [ ] 9. Frontend SPA
  - [ ] 9.1 Page shell, data loading, top 5 section and full ranked list with reason, source and original link.
    - _Requirements: R10.1, R10.2, R10.3_
  - [ ] 9.2 Breakdown expander, source status footer, stale/empty banners.
    - _Requirements: R10.4, R10.7, R10.8_
  - [ ] 9.3 Dark and light themes with OS default and persistence.
    - _Requirements: R10.5_
  - [ ] 9.4 Performance and accessibility pass (keyboard, contrast, `textContent` rendering).
    - _Requirements: R10.6_

- [ ] 10. Secrets and rules check
  - Scan the repo for keys/tokens, confirm no env secrets, confirm `.kiro/` is not ignored.
  - _Requirements: R12.1, R12.2, R12.4_

- [ ] 11. Deploy and submission
  - Deploy to a free host, add README usage, license check, demo video notes, Kiro usage write-up.
  - _Requirements: R11.4, R12.1_
