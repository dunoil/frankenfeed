# Devpost submission draft: FrankenFeed (Kiroween 2026)

Status: SUBMITTED 29 Nov 2026 08:50 WITA (submission 1324953). Public project page: https://devpost.com/software/frankenfeed. Editable until the deadline 4 Dec 2026 14:00 PT = 5 Dec 2026 06:00 WITA. Demo video: https://www.youtube.com/watch?v=rLEu8jLVZRs.
Submission deadline: 4 Dec 2026 14:00 PT = 5 Dec 2026 06:00 WITA. Submitting early is safe; Devpost drafts can be updated until the deadline.

## Title

FrankenFeed

## Category

Frankenstein

## Tagline

One ranked morning brief from RSS, GitHub, YouTube, and Hacker News.

## Text description (paste into the Devpost description field)

Every morning I used to open forty tabs. FrankenFeed stitches four sources into one ranked brief: RSS feeds, GitHub trending, YouTube videos, and Hacker News.

Each item is scored by a fixed, transparent formula (recency, source weight, interest match, popularity) and shown with a human-readable reason and a full score breakdown, so the ranking is never a black box. The top 5 cards carry summaries; the full ranked list is one click away. The brief rebuilds daily at 06:00 UTC, and a Refresh button rebuilds it on demand (limited to once every 10 minutes).

Sources run independently. If one source fails, the rest of the brief is unaffected, and if everything fails you still see yesterday's brief marked stale. Items are deduplicated by canonical URL, and items older than the 48-hour window are excluded.

The app is a small TypeScript and Node service with a single-page frontend: dark and light themes, keyboard navigation, and a source-status footer that shows what each source did. No API keys, no paid services, no accounts. The deployed demo runs an example profile (7 RSS feeds, 5 YouTube channels, GitHub trending topics, Hacker News); cloning the repo lets you use your own subscriptions in `config/subscriptions.json`.

Built with Kiro, spec first: requirements, design, and a task list written before any application code, plus steering files for product, tech, and structure. The full Kiro write-up is in `docs/KIRO_USAGE.md` and summarized below.

Known limits, stated plainly: YouTube transcripts are blocked from some networks, so those videos are summarized from their description and marked as such. GitHub's unauthenticated API can rate-limit from shared datacenter IPs; when it does, the GitHub source is marked degraded and the rest of the brief is unaffected. The deployed host is Render's free tier, so the instance sleeps after about 15 minutes idle and the first request after idle takes longer.

## URLs

- Live app: https://frankenfeed.onrender.com
- Repository: https://github.com/dunoil/frankenfeed
- Demo video (YouTube): https://www.youtube.com/watch?v=rLEu8jLVZRs (Public, uploaded 29 Nov 2026; file `demo/frankenfeed-demo.mp4` in the repo: 85.80 s, 1920x1080, -14.93 LUFS, true peak -1.19 dB).

## How Kiro was used (paste into the Devpost Kiro write-up field, or link `docs/KIRO_USAGE.md`)

FrankenFeed was built spec first in Kiro Web. One session wrote the spec (12 requirements in EARS style, design with the fixed scoring formula, and an 11-task plan) and three steering files (product, tech, structure) before any application code. Separate sessions then executed the spec's tasks in order, ran the tests after each one, and updated the design when reality differed from the plan. Total Kiro credit use was about 22 of the 4,000 Kiroween credits.

Surfaces used: Kiro Web for the whole build (spec, steering, implementation, documentation). The Kiro CLI was used once for login verification and then suspended (support case 179587812400738), so no CLI sessions contributed code. No Kiro Crew app was built.

Custom agents: none. The spec's tasks were specific enough that one agent executing them in order, with the steering files as the rules, was sufficient.

Agent hooks: `.kiro/hooks/test-on-save.json` defines two hooks, added during pre-submission hardening: PostFileSave on scoring, adapter, and config files runs the scoring, property, and config tests; PostTaskExec runs the full suite plus typecheck plus the rules check. Both commands were verified by hand; the hooks have not yet fired inside a Kiro session because the CLI was suspended before they could be exercised.

Spec-driven development vs vibe coding: the formula, the tie-break order, the reason templates, and the determinism rules were written down in the design before the scoring code existed, which made the scoring code a set of pure functions with tests for repeated runs and shuffled input. Requirement IDs are test targets: tasks cite the IDs they satisfy, and tests are named after the behavior they check.

Steering docs: `product.md` (the 60-second morning moment, audience, scope), `tech.md` (stack, free-public-sources-only, no API keys, determinism), `structure.md` (repo layout, naming). The steering rule that made the biggest difference was "no keys, no secrets": it became an executable check (`npm run check:rules`) that scans the repo for secrets, env files, and a missing or gitignored `.kiro/`.

MCP: `.kiro/settings/mcp.json` configures a fetch server (`@wordbricks/fetch-mcp` 1.3.0, verified with a real MCP initialize handshake). It lets a Kiro session fetch a URL's contents instead of guessing from memory. The official `@modelcontextprotocol/server-fetch` package is no longer published, so this maintained fork was used instead.

Property-based testing: `test/property.test.ts` uses fast-check (5 properties, 100 generated cases each): score and breakdown bounds and sum, rank order-independence under shuffle and reversal, GitHub popularity strictly increasing in stars, URL canonicalization idempotence, and same-URL merging. Result: no violations found; the invariants held on every generated case.

Kiro powers: none used by name. The build used the surfaces that mattered for it: spec-driven development, steering files, and the Kiro Web session workflow.

Honest note: the scoring formula change (1.0.0 to 1.1.0, GitHub popularity from total stars instead of stars per hour), the property tests, the hooks, the MCP config, and the UI polish were applied by the owner's QA agent during pre-submission hardening, not by a Kiro session. They are listed with commit hashes in `docs/KIRO_USAGE.md` so the submission stays truthful.

## Requirement checklist (from the contest brief, section 3)

1. Working software application built using Kiro, entered into one category (Frankenstein). DONE. Live at https://frankenfeed.onrender.com, repo at https://github.com/dunoil/frankenfeed.
2. URL to the functional application, free of charge until the Judging Period ends (29 Jan 2027). DONE. No login needed; no credentials. Free Render tier sleeps after about 15 minutes idle (documented in the README).
3. Public GitHub repository with a license file GitHub detects. DONE. Public, MIT License, GitHub API confirms `license.key mit`; LICENSE file at the repo root.
4. `/.kiro` directory at the repo root, committed, NOT gitignored. DONE. Contains `specs/frankenfeed/` (requirements, design, tasks), `steering/` (product, tech, structure), `hooks/test-on-save.json`, `settings/mcp.json`. No `agents/` directory: no custom agents were created. Verified not gitignored; `npm run check:rules` enforces it (114 files scanned, 0 findings).
5. Text description explaining the features and functionality. DONE. Above.
6. Demo video under 3 minutes, public on YouTube. DONE. https://www.youtube.com/watch?v=rLEu8jLVZRs (85.80 s, uploaded 29 Nov 2026, judged READY 90/100 in round 5; rebuild 6 changed zoom on two segments only and was re-verified by the builder).
7. Write-up on how Kiro was used. DONE. `docs/KIRO_USAGE.md`, summarized above.
8. Category-specific extras. NOT APPLICABLE. Frankenstein has no separate-folder requirement. Bonus prizes (blog post, social post) are optional and NOT done; see gaps below.

## Gaps and what still needs the owner

1. DONE 29 Nov 2026: demo video uploaded to public YouTube (https://www.youtube.com/watch?v=rLEu8jLVZRs); URL pasted above and in the README.
2. DONE 29 Nov 2026 08:50 WITA: submitted on Devpost (submission 1324953), verified 5/5 steps done on the manage page and SUBMITTED TO Kiroween 2026 on the public page https://devpost.com/software/frankenfeed. Editable until the deadline.
3. Optional Bonus Blog Prize: publish a public blog post about Kiro and the project during the Submission Period, mentioning Kiroween 2026, and link it in the submission. NOT done; needs the owner's approval to publish.
4. Optional Social Blitz Prize: publish a public social post starting with #KiroweenHackathon26 about a favorite thing about Kiro and how it changed the development approach, and link it in the submission. NOT done; needs the owner's approval to publish.
5. Optional: a free external uptime check for the Render service (the app must stay up until 29 Jan 2027). Deferred; needs a third-party account.
6. Deliberately deferred by design, disclosed in the README: there is no in-UI personalisation editor (the deployed demo runs the example profile; cloning the repo lets you use your own list).

## Pre-submission quality gate

- Judge round 1 (29 Nov 2026): NOT READY, 61/100.
- Grind: 7 commits fixing every blocker and major that had a fix (formula 1.1.0, property tests, hooks, MCP config, live smoke test, UI fixes, broader profile, docs rewrite). Full findings and triage: `.100x/review/pre-submission-findings.md`, `.100x/review/pre-submission-triage.md`.
- Judge round 2 (29 Nov 2026, fresh judge): NOT READY, 69/100, Stage One PASS. The only blocker is this submission itself (no YouTube link, no Devpost submission yet). Findings and triage: `.100x/review/pre-submission-findings-r2.md`, `.100x/review/pre-submission-triage-r2.md`.
- Live verification after the final push: homepage 200, `GET /api/brief` 200, formulaVersion 1.1.0, 71 items (RSS ok 5, GitHub ok 20, YouTube ok 2 with transcript-fallback note, HN ok 60), live smoke test 2/2 passed, test suite 147 passed, typecheck and rules clean.
- Known limitation, disclosed: the top 5 of the live brief is currently all GitHub. Popularity now differentiates between trending repos instead of saturating, but the top ranks follow from the stated formula and the example profile's interests (rust, llm, typescript are the queried GitHub topics). Weights were deliberately NOT rebalanced to manufacture diversity.
