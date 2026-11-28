# How Kiro was used to build FrankenFeed

## Summary

FrankenFeed was built spec first. The requirements, design and task list were written as a Kiro spec before any application code. Steering files carry the product vision, the stack and the repo conventions. Implementation then ran as separate Kiro sessions that executed the spec's tasks in order, ran the tests after each one, and updated the spec when reality differed from the plan.

Everything Kiro produced lives in the repository under [`.kiro/`](../.kiro/).

## What is in `.kiro/`

| Path | Purpose |
|---|---|
| `.kiro/specs/frankenfeed/requirements.md` | 12 requirements in EARS style with numbered acceptance criteria (R1 to R12). |
| `.kiro/specs/frankenfeed/design.md` | Architecture, data model, interfaces, the fixed ranking formula, reason templates, error handling, security. |
| `.kiro/specs/frankenfeed/tasks.md` | The implementation plan. Each task lists the requirement IDs it satisfies and is ticked as it is finished. |
| `.kiro/steering/product.md` | The 60-second morning moment, audience, what is in and out of scope. |
| `.kiro/steering/tech.md` | Stack, free-public-sources-only and no-API-keys rules, determinism rules. |
| `.kiro/steering/structure.md` | Repo layout, file and naming conventions, where specs and steering live. |
| `.kiro/hooks/test-on-save.json` | Agent hooks (added during pre-submission hardening, see below). |
| `.kiro/settings/mcp.json` | MCP server configuration (fetch server, added during pre-submission hardening, see below). |

## How the work went

1. **Spec session.** One session created the three spec files and the three steering files from the README, with no application code. The spec fixed the scoring formula (weights 0.35, 0.15, 0.30, 0.20; 12-hour half-life; version 1.0.0), the tie-break order, and the rule that every ranked item gets a stored breakdown and a human-readable reason.
2. **Tasks 1 to 4.** Scaffold, shared types and config, the HTTP helper, and the four source adapters, each with fixtures and parsing tests.
3. **Tasks 5 to 7.** URL normalization and dedupe, the scoring and reason code, and the brief orchestration with an atomic daily cache and a stale fallback.
4. **Tasks 8 to 10.** The API and scheduler, the web app, and a rules check for secrets and `.kiro/`.
5. **Task 11 (documentation part).** README usage, this write-up and the demo notes. Deployment is done separately by the owner (Render, free tier, Singapore).

## What the spec did for the build

- **Requirement IDs as test targets.** Tasks cite requirement IDs, and tests are named after the behavior they check (for example "stale fallback", "429 with Retry-After", "same input twice gives the same text"). It was easy to see which acceptance criteria had a test.
- **Determinism was written down first.** Because the formula, rounding and tie-break order were in the design, the scoring code is a set of pure functions, and the tests check repeated runs and shuffled input.
- **Design kept in sync.** When implementation taught something, `design.md` was updated in the same commit. Examples: adapters take an injected `http` function instead of `fetch`; each score factor stores a `raw` measure so the reason can be built from the breakdown alone; the reason text is rendered in a fixed order; the YouTube transcript method and its failure behavior; and the consent cookie the owner verified on their own machine.
- **Steering rules held the line.** The "no keys, no secrets" and "free public sources only" rules from `tech.md` became an executable check (`npm run check:rules`).

## Agent hooks

`.kiro/hooks/test-on-save.json` defines two hooks, added during pre-submission hardening (not by a Kiro session, see "What Kiro did not build" below):

- **PostFileSave** on `src/server/scoring/**`, `src/server/*adapter*`, `src/server/config.ts` and `src/server/scoring/scoring.config.json`: runs the scoring, property and config tests.
- **PostTaskExec**: runs the full test suite plus typecheck plus `npm run check:rules`.

Both hook commands were run by hand and pass. The hooks have **not yet fired inside a Kiro session**: the Kiro CLI account was suspended (support case 179587812400738) before they could be exercised, and the build sessions ran in Kiro Web. They are configured, verified by hand, and ready for the next Kiro session.

## MCP

`.kiro/settings/mcp.json` configures one MCP server, `fetch`, using `@wordbricks/fetch-mcp` 1.3.0 over stdio. It lets a Kiro session fetch a URL's contents (for example a feed or an API doc) instead of guessing from memory. It was verified by hand on 29 Nov 2026 with a real MCP initialize handshake (protocol 2024-11-05, server "Fetch" 1.3.0, tools capability). The official `@modelcontextprotocol/server-fetch` package is no longer published (404 on the npm registry), so this maintained fork was used instead. The config was added during pre-submission hardening (see below), not by a Kiro session.

## Property-based testing

`test/property.test.ts` uses fast-check (5 properties, 100 generated cases each): score and breakdown bounds and sum, `rankItems` order-independence under shuffle and reversal, GitHub popularity strictly increasing in stars, `canonicalizeUrl` idempotence, and `normalizeItems` merging same-canonical-URL items. Result: **no violations found**; the invariants held on every generated case. Property tests were added during pre-submission hardening (see below), not by a Kiro session.

## Custom agents

No custom agents were used. The spec's tasks were specific enough that one agent executing them in order, with the steering files as the rules, was sufficient; no task needed a specialized role, and no sub-agent was spun up inside Kiro for a part of the build.

## Kiro powers

No Kiro powers were used by name. The build used the surfaces that mattered for it: spec-driven development (requirements, design, tasks), steering files, and the Kiro Web session workflow. The CLI was used once for login verification (`kiro-cli whoami`, 28 Nov 2026) and was then suspended (see below), so no CLI sessions contributed code.

## Spec changes while testing the deployed app

Two changes were made after the app was live, both recorded in the spec files:

- **Scoring formula 1.0.0 to 1.1.0** (`design.md` section 5, `requirements.md` R8.1, `tasks.md`): the Popularity factor for GitHub used to saturate on stars per hour, which made every trending repo score the full 0.20 and the top of the brief a GitHub list. It now uses total stars on a log scale (cap 20,000), so trending repos differentiate. Hacker News still uses discussion per hour.
- **Broader example profile** (`config/subscriptions.example.json`): 3 to 7 RSS feeds and 2 to 5 YouTube channels, after the deployed brief showed RSS and YouTube as garnish next to GitHub and Hacker News. Every added URL was checked to return 200 first.

## Credits used

About **22 of 4,000** Kiroween credits, from the per-session usage Kiro Web reported: spec 0.81, tasks 1-4 7.18, tasks 5-7 3.59, tasks 8-10 plus documentation 10.19, one PONG test 0.02. The usage page was not re-checked after the build; the demo video build and the pre-submission hardening used no Kiro credits.

## Verification (outside the Kiro sandbox)

The Kiro Web sandbox had no access to the npm registry or the live sources, so Kiro's own sessions ran the tests with fixtures and a small local stand-in for Vitest's API. Everything below was verified **outside Kiro, on the owner's machine, with the real toolchain**:

- `npm test`: 147 tests pass (2 live-smoke tests skipped by default), including the 5 property tests above.
- `npm run typecheck` and `npm run check:rules`: clean (115 files scanned, 0 findings).
- `npm run build` works (Vite) and `dist/web/theme-init.js` is copied.
- The app was opened in a real headless browser (light and dark themes, screenshots viewed) and renders cleanly, including the amber RSS-failed banner and the refresh rate-limit message.
- Live end-to-end `buildBrief` from the machine: 81 raw items deduped to 67 ranked, deterministic top 5.
- The deployed app on Render was verified live: homepage 200, `GET /api/brief` 200, all four sources reporting status, 69 items in the brief at last check. A gated live smoke test (`test/live-smoke.test.ts`, run with `FRANKENFEED_LIVE_SMOKE=1`) checks the deployed brief and homepage against the local config.

## Honest notes

- YouTube transcripts are **not reliable**: the watch page intermittently returns 429, some page variants carry no caption tracks, and the timedtext URL appears IP-bound to the shared egress proxy (all caption fetches return 200 with 0 bytes), on Render as well as on the owner's machine. The adapter falls back to the video description and marks the item `transcript: false`. The README says this plainly.
- GitHub's unauthenticated search API rate-limits from shared datacenter IPs: the GitHub source was degraded (0 items) on the first night on Render and recovered later. The brief stays complete from the other sources.
- The Kiro CLI account was **temporarily suspended** on 28 Nov 2026 ("Your User ID is temporarily suspended. We detected unusual user activity..."), after a device-flow login from the owner's browser. Support case 179587812400738 is open; the reply is awaited. No CLI work was possible during pre-submission hardening, and nothing in this repo was built with the CLI.

## What Kiro did not build (QA polish, applied outside Kiro)

The following were applied by the owner's QA agent during pre-submission hardening, not by a Kiro session. They are small fixes and additions, and they are listed here so the submission stays truthful:

- `bfaaa7a` remove the Kiro user ID from the public README (privacy).
- `745d0fe` fix a misleading velocity label and a transcript claim in `product.md`.
- `b5f55cd` freeze card ages at generation time, rename the fourth factor to Popularity, state dedupe in the footer.
- `4216322` scoring formula 1.1.0 (GitHub popularity from total stars, not stars per hour).
- `07cf087` property-based tests with fast-check (see above).
- `42da01e` agent hooks and the MCP fetch server config (see above).
- `58951bc` live smoke test against the deployed app.
- `b08782a` UI fixes: numeric score on each card, UTC label on the generation time, per-source badge colours, honest footer wording.
- `8b0d5b0` broader example profile (7 RSS feeds, 5 YouTube channels).
- The Render deploy (dashboard, GitHub sign-in) and the demo video (screen recordings of the live app, assembled with ffmpeg) were also done outside Kiro.

The spec files, steering files, and the application code in commits `05c2850` through `a42da4e` were built in Kiro Web sessions. The spec is browsable on GitHub at https://github.com/dunoil/frankenfeed/tree/master/.kiro/specs/frankenfeed, and the ticked task list at https://github.com/dunoil/frankenfeed/blob/master/.kiro/specs/frankenfeed/tasks.md.
