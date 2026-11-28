# Product: FrankenFeed

## Vision
FrankenFeed stitches live public signals (RSS, GitHub, YouTube descriptions, Hacker News) into one ranked daily brief. Each item comes with a plain-language reason for its rank. It is the Frankenstein-category entry for Kiroween 2026.

## The 60-second morning moment
The user opens the app and sees the top 5 items for the day. Each shows a title, source, reason and link. They can read all five in about 60 seconds, then optionally scroll the full ranked list. No infinite scroll, no tab sprawl.

## Audience
Individual developers and tech-curious readers who follow a handful of blogs, repos, channels and HN, and want one daily digest. Single user, personal subscription list.

## In scope
- Four sources: user-subscribed RSS/Atom, GitHub public releases and trending, YouTube channel descriptions (transcripts unavailable, no API key), Hacker News top stories.
- One common item model, URL deduplication, per-source error isolation.
- Deterministic, explainable ranking with a stored score breakdown and a reason for every item.
- Single-page web UI with dark and light themes. Daily refresh and cached brief.
- Subscriptions kept as the user's own list (a local config file or browser-stored list).

## Out of scope
- Paid services, API keys, tokens, OAuth or any secret.
- Accounts, multi-user hosting, social features, comments.
- Machine-learned or LLM ranking (ranking must be reproducible).
- Mobile native apps, push notifications, email delivery.
- Scraping behind logins or private content.

## Contest constraints
- Deadline: 4 Dec 2026 14:00 PT.
- Public repo, open-source license (MIT), `/.kiro` at repo root and not gitignored.
- Working app URL, description, public demo video under 3 minutes.
