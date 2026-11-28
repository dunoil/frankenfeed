# FrankenFeed — Kiroween 2026

Personal intelligence briefing app (Frankenstein category) for the Kiroween 2026 hackathon (AWS, Devpost, $100K+).

## The moment

You open FrankenFeed in the morning. In 60 seconds you know the five things that matter today across everything you follow, and why each one made the cut. No doomscroll, no 40 open tabs, one ranked daily brief.

## What it does

FrankenFeed stitches live signals into one ranked daily brief:

- **RSS feeds** the user subscribes to (tech news, blogs, release notes)
- **GitHub activity** (releases and trending repos in the user's areas)
- **YouTube transcripts** (new videos from subscribed channels, summarized from the transcript)
- **Hacker News** (top stories, with discussion signal)

Every item is scored and ranked with a transparent reason (recency, source weight, user interest match, discussion velocity). Every brief shows its sources and links back to them.

## Stack

- Frontend: single-page web app, fast and readable, dark and light themes
- Backend: small Node service (or serverless-style handlers) that fetches, normalizes, scores, and caches the daily brief
- No paid services. All sources are free public feeds and APIs. No API keys in the repo.
- Built with Kiro: specs, steering files, hooks, and MCP servers live in `.kiro/` at the repo root (NOT gitignored, per contest rules).

## Contest rules that shape this repo

- Submission deadline: 4 Dec 2026 14:00 PT (5 Dec 06:00 WITA)
- Public GitHub repo with a detectable open-source license
- Working app URL, text description, public YouTube demo under 3 minutes
- Detailed Kiro usage write-up
- `/.kiro` directory at the repo root, NOT gitignored (disqualification risk if missing)
- Credits are strictly for building the submission; 4,000 Kiroween credits on the account (bucket `kiroween26`, 0/4000 used, expires 31 Dec 2026 23:59 PT)

## Accounts

- Kiro: Sign in with Google as pasticairterusan@gmail.com, Free plan. Kiro user ID `d-9067c98495.3448c4d8-80f1-703f-b264-6b04db400689`.
- Devpost: dunoil (name Ahmad Riduan, matches KTP for Didit verification, completed 24 Nov 2026).
- Kiro CLI 3.5.0 on the VM, device-flow sign-in.

## Status

- 28 Nov 2026: credits redeemed and verified (4,000 available). Build starting.
