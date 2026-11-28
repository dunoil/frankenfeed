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

Hooks and MCP servers are not used in this repository so far.

## How the work went

1. **Spec session.** One session created the three spec files and the three steering files from the README, with no application code. The spec fixed the scoring formula (weights 0.35, 0.15, 0.30, 0.20; 12-hour half-life; version 1.0.0), the tie-break order, and the rule that every ranked item gets a stored breakdown and a human-readable reason.
2. **Tasks 1 to 4.** Scaffold, shared types and config, the HTTP helper, and the four source adapters, each with fixtures and parsing tests.
3. **Tasks 5 to 7.** URL normalization and dedupe, the scoring and reason code, and the brief orchestration with an atomic daily cache and a stale fallback.
4. **Tasks 8 to 10.** The API and scheduler, the web app, and a rules check for secrets and `.kiro/`.
5. **Task 11 (documentation part).** README usage, this write-up and the demo notes. Deployment is done separately by the owner.

## What the spec did for the build

- **Requirement IDs as test targets.** Tasks cite requirement IDs, and tests are named after the behavior they check (for example "stale fallback", "429 with Retry-After", "same input twice gives the same text"). It was easy to see which acceptance criteria had a test.
- **Determinism was written down first.** Because the formula, rounding and tie-break order were in the design, the scoring code is a set of pure functions, and the tests check repeated runs and shuffled input.
- **Design kept in sync.** When implementation taught something, `design.md` was updated in the same commit. Examples: adapters take an injected `http` function instead of `fetch`; each score factor stores a `raw` measure so the reason can be built from the breakdown alone; the reason text is rendered in a fixed order; the YouTube transcript method and its failure behavior; and the consent cookie the owner verified on their own machine.
- **Steering rules held the line.** The "no keys, no secrets" and "free public sources only" rules from `tech.md` became an executable check (`npm run check:rules`).

## Honest notes

- The build sandbox had no access to the npm registry or the live sources. Tests therefore use hand-written fixtures and ran under a small local stand-in for Vitest's API. The real toolchain (Vitest, Vite, `tsc`) is run on the owner's machine.
- Live behavior was confirmed by the owner for one point: the YouTube watch page needs the public `CONSENT=YES+1` cookie to return caption tracks. Other live behavior (GitHub rate limits, YouTube blocking by network) is documented as a known limit and handled by fallbacks.
- The web app was checked with unit tests and a fake DOM, plus a computed contrast check for both themes. It was not opened in a real browser in the sandbox.

## Suggested additions before submission

- Screenshots of the spec files and the ticked task list.
- The number of Kiro credits used (not visible from inside a session).
- Any spec changes made while testing the deployed app.
