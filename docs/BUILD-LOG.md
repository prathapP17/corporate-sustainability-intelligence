# Build log

How the project was built, phase by phase. For what it is and how to run it, see the [README](../README.md).

## Dataset (December 2026)

117 curated company files in `data/companies/`: 106 `detailed` (all eight core metrics researched for the latest
reported year from a primary document), 1 `partial` and 10 `profile_only` (the company's report could not be saved;
the blocked URLs are recorded as `blocked_source` data gaps). Every disclosed value cites a source and a page, and
`npx tsx scripts/research-check.ts --all` confirms each reported number and its quoted wording on the cited page of the
local copy of the report. How a company is researched: [docs/RESEARCH-PROTOCOL.md](RESEARCH-PROTOCOL.md). A random
sample for human verification: [docs/SPOT-CHECK-2026-12-11.md](SPOT-CHECK-2026-12-11.md). Downloaded reports live in
`data/external/reports/` (git-ignored, never committed).

## Phase 1 (scaffold)

- `data/companies/<id>.json`: curated company files (zod-validated, every value cites a source and page)
- `data/peer-groups.json`: five broad peer groups (navigation; analysis uses each company's SASB industry codes)
- `src/lib/metrics/dictionary.ts`: metric dictionary v1 (cross-industry, all 15 Scope 3 categories, SASB industry metrics)
- `src/lib/schema/`: schema, rule-3 context fields, four disclosure states, cross-field validation
- `src/lib/db/`: additive-only migrations, backup-before-migrate, seeding into `data/benchmark.db` (SQLite, WAL)
- Pages: dashboard (`/`) and company profile (`/companies/[id]`)

## Phase 2 (dashboards)

- `/compare`: pick companies and a topic; values side by side with comparability flags; one-metric chart
- `/peers`, `/peers/[group]`: peer benchmarks; median only with 3+ comparable values
- `/targets`: targets with progress vs a straight-line path (derived)
- `/transparency`: 18-item checklist; `/rankings`: transparency and performance rankings
- `/methodology`, `/downloads`: CSV, XLSX and PDF exports with provenance (internal notes stripped)
- Scoring code: `src/lib/scoring/`; scores are computed at seed time

## Phase 3 (upload and extraction pipeline)

- `/review` (signed-in accounts; see phase 5): upload PDF, XLSX or ESEF/XHTML reports; review proposals; audit log
- `npm run worker`: background worker (job queue, time-outs, retries, stuck-job recovery, memory guard)
- Rule-based extractor (`src/lib/pipeline/extract/`), plus optional Claude extraction when `ANTHROPIC_API_KEY` is set
- Evidence gate: a value can be approved only if its wording and number are found again in the stored page text
  (or spreadsheet cell); otherwise it is blocked and needs an override with a reason
- Conflicts with curated values must be approved as a restatement (history kept) or rejected
- Approval writes into `data/companies/<id>.json`, re-validates, re-seeds, and records the reviewer in the audit log
- Scanned (image-only) pages are flagged "needs OCR"; OCR comes in a later phase
- Setup: run `npm run dev` (or `build` + `start`) and `npm run worker`, then create an account (phase 5).
  Approvals refresh the prerendered public pages and the CSV download on their next visit; no rebuild needed.

## Phase 4 (automated discovery and scheduled refresh)

- `data/discovery.json`: per company, the official pages to crawl, the company's own domains, and an optional SEC CIK
  (checked against the filer name, so a wrong CIK is ignored). Optional `excludePatterns` (case-insensitive regexes) leave
  out links that belong to another entity or product line, e.g. Siemens Limited (India) for Siemens AG, or Apple's
  per-product environmental reports
- Report filter: report words are matched on the file name and link text only (never folder names); product sheets,
  policies, certificates, legal statements and minerals reports are left out, as are reports naming a country other than
  the company's headquarters country (country or subsidiary reports). Each run's notes count what was left out and why
- `npm run refresh`: crawls the configured pages (plus one level of same-site report pages) and SEC EDGAR, records report
  links, detects new or changed files (ETag / Last-Modified / size), then runs the worker for anything fetched
- Polite crawling: robots.txt checked on every request and redirect, 2 s per host, size caps, a generic bot name;
  bot-protection pages (Cloudflare, Imperva, plain 403) are recorded as blockers and never worked around
- **Auto-fetch rule (decided 2026-11-24):** reports on a company's own allow-listed domain, in English, from this year or
  last, at most 3 per company per run, are downloaded automatically. Everything else (other domains, SEC filings, older or
  non-English reports) waits on `/review/discovered` until a reviewer clicks Fetch. Extracted values still need review.
- A company's first run records a silent baseline; later runs raise alerts for new reports, changed reports, changed
  benchmark sources, possible restatements (extracted value differs from a curated value), blocked sites and failed fetches
  on `/review/alerts`
- Weekly schedule (macOS): `npm run launchd:print` shows the job; `npm run launchd:install` installs it (Mondays 07:00,
  log in `data/logs/refresh.log`); `npm run launchd:uninstall` removes it
- SEC EDGAR needs `SEC_USER_AGENT` (your organisation and a contact email) in `.env.local`

## Phase 5 (accounts, roles, hardening, hosting)

- Email + password accounts with three roles: **viewer** (read the review area), **reviewer** (upload, fetch,
  approve, reject), **admin** (also manage accounts at `/review/users`). Public dashboards stay open to everyone.
- First admin: `npm run users -- invite --email you@example.org --name "Your Name" --role admin` prints a one-time
  link to set the password. The app sends no email; admins pass invite and reset links on themselves.
- Security: scrypt password hashes; session and link tokens stored only as hashes; sessions end after 8 h idle or 7
  days; lockout after 8 wrong passwords; per-address throttling; same-origin checks on every change; CSP, frame,
  sniffing, referrer and permissions headers; `/review` and `/api/` kept out of search engines
- Local mode (no `APP_ORIGIN`): the review area still answers on localhost only. Hosted mode: Docker image +
  `compose.yaml` (Caddy HTTPS, web, worker, scheduler for weekly refresh and daily snapshot backups). See
  [docs/DEPLOYMENT.md](DEPLOYMENT.md); nothing is deployed until you run it on your own server.

## Phase 6 (extra features)

- **Targets:** pace check for absolute emissions targets against SBTi's near-term minimums (4.2%/yr for 1.5 °C, 2.5%/yr
  for well-below 2 °C), plus each company's status from the SBTi Target Dashboard (`data/sbti.json`, extracted by
  `npm run sbti:import` from the downloaded files in `data/external/sbti/`, which stay out of git; each company is pinned
  in `data/sbti-matches.json`). Disagreements, such as a removed SBTi commitment, are flagged.
- **`/scope3`:** heatmap of the 15 Scope 3 categories per company, with each category's share of the company's own total
  (derived, same year and boundary only). **`/industry`:** SASB/ISSB industry KPIs within each peer group.
- **AI summaries** (`/review/summaries`, `npm run summaries`): Claude writes 3–6 cited sentences from the company's
  curated facts (`data/summaries/<id>.json`). Needs `ANTHROPIC_API_KEY`; costs API credits per summary.
- **News signals** (`/review/news`, `npm run news`, and part of the weekly refresh): GDELT headlines per company and topic,
  shown publicly only after a reviewer approves each one with a note; never used in values or scores.
- **Decision (2026-11-25), an exception to brief rule 7:** AI summaries are published without human review, labelled
  "Written by AI", and only if an automatic check passes (every number appears in a cited fact; no comparisons,
  rankings, judgements or forecasts). They are hidden as soon as the underlying data changes. News stays under rule 7.

## Phase 7 (evaluation and hardening)

- **Extraction evaluation:** 184 curated values from 8 source reports as gold answers; at the end of phase 7 the
  rule-based extractor found 36% with 44% judged precision (improved since: see below and
  [docs/EVALUATION.md](EVALUATION.md)). Claude can be evaluated with the same
  set once an API key is set.
- **OCR:** image-only PDF pages are read with Tesseract (offline, English), labelled "(OCR)", at lower confidence.
- **Accessibility:** axe-core (WCAG 2.1 A/AA) checks every public page in light and dark mode and every review page
  in the end-to-end suites; 0 violations.
- **Performance budgets:** `perf-budgets.json`, checked by `npm run perf` on a production build.
- **CI:** GitHub Actions runs `npm audit`, validate, typecheck, lint, unit tests and the build on every push.
- **Backups:** `npm run restore:drill` proves the newest snapshot restores cleanly.
- **Docs:** [METHODOLOGY](METHODOLOGY.md), [DATA_MODEL](DATA_MODEL.md), [DEPLOYMENT](DEPLOYMENT.md),
  [EVALUATION](EVALUATION.md).

## Improvement pass (2026-11-25)

Audit: [docs/AUDIT-2026-11-25.md](AUDIT-2026-11-25.md). Changes:

- **Industry classification:** SASB industry codes per company are the analytical key; broad peer groups are for
  navigation only. Industry metrics, peer medians and peer ranks use the SASB industry. Samsung and Siemens list two SASB
  industries and are flagged "classification needs review" (kept out of medians and ranks until a primary one is
  confirmed).
- **One comparability engine** (`src/lib/scoring/comparability.ts`) for comparisons, charts, medians, scores, ranks, the
  map and exports; medians also check reporting period and consolidation approach, and list every excluded value with
  its reason.
- **Dashboard:** overview figures, an interactive headquarters map (self-hosted, no tiles or keys; metric, region,
  industry, peer group, disclosure and period filters; clustering, zoom and pan; selected-company panel; list
  alternative), sustainability overview (disclosure states, never totals), industry/region insights, recent activity,
  and pending-review counts for reviewers only. `/companies` lists all companies.
- **Navigation** grouped into Explore, Performance, Transparency and Administration, with company search, a theme
  switch (system/light/dark) and a phone menu.
- **Roles** match brief section 7: exports need a viewer account; the review queue needs reviewer; the audit log needs
  admin.
- **AI summaries:** a much stricter per-sentence evidence gate and a manual-review fallback for wording-only failures.
- **Extraction:** judged precision 44.4% → 90.8%, recall 36.4% → 58.7% (53.8% like for like); one proposal per metric
  and year, ambiguous values skipped and listed; review states shown per document. See
  [docs/EVALUATION.md](EVALUATION.md).
- **Tests:** workflow, permission, comparability, classification, map and adversarial AI-summary tests.
