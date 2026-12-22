# Corporate Sustainability Intelligence

A benchmark of sustainability disclosures covering 117 global companies, where every value cites its source.

![Dashboard showing 117 companies, 2,815 disclosed values with sources, and a map of company headquarters](docs/images/dashboard.png)

## At a glance

| | |
| --- | --- |
| Companies | 117: 106 detailed, 1 partial, 10 profile-only |
| Disclosed values | 2,815, of which 118 are derived by calculation |
| Extractor precision | 90.8% on 184 reference values from 8 reports |
| Extractor recall | 58.7% on the same 184 reference values |

## Limits

- 10 companies' reports could not be saved, so those companies have profiles only
  ([docs/BLOCKED-REPORTS.md](docs/BLOCKED-REPORTS.md)).
- The recall goal of 70% was not met.
- The extractor has no held-out test set: it was improved on the same 184 values it is measured on
  ([docs/EVALUATION.md](docs/EVALUATION.md)).
- The Claude extractor has not been evaluated.

## My role

I set the requirements, evidence rules and research method, reviewed each phase, and checked a sample of 200+ values
by eye. The code was written mostly by Claude Code.

## More

- [Build log](docs/BUILD-LOG.md): what each build phase added
- [Research protocol](docs/RESEARCH-PROTOCOL.md), [methodology](docs/METHODOLOGY.md),
  [data model](docs/DATA_MODEL.md), [evaluation](docs/EVALUATION.md), [deployment](docs/DEPLOYMENT.md)
- [Project brief](NEXT_PROJECT_BRIEF.md): the rules and phases

## Run it locally

```bash
npm install
npm run validate      # check data files against the rules
npm run seed          # build data/benchmark.db from the data files
npm run dev           # http://localhost:3000
npm run typecheck && npm run lint && npm test
npm run build         # runs validate + seed first
npm run test:e2e      # needs a build; uses installed Chrome (CHROME_PATH to override)
npm run test:e2e:pipeline   # review pipeline end to end, in a temporary data folder
npm run worker        # extraction worker (add -- --once to drain the queue and exit)
npm run refresh       # discovery + extraction now (add -- --company apple to limit)
npm run refilter      # re-apply changed filters to queued links (dry run; add -- --apply, which backs up first)
npm run users -- list # accounts: list | invite | link | role | disable | enable (see docs/DEPLOYMENT.md)
npm run backup        # snapshot backup into data/backups/snapshot-<time>/ (keeps 14)
npm run sbti:import   # re-extract data/sbti.json from downloaded SBTi files (ask before downloading new ones)
npm run summaries -- --company apple   # AI summary (or --stale for all without a current one)
npm run news          # search GDELT now; items wait on /review/news
npm run eval          # extraction evaluation against the curated values (npm run eval:gold to rebuild the gold set;
                      # -- --label=name to keep a run, -- --no-year to withhold the reporting year)
npm run perf          # performance budgets (needs a build and Chrome)
npm run restore:drill # verify the newest backup snapshot restores cleanly
npm run extract-text -- <file.pdf>   # page-marked text for manual research
npx tsx scripts/research-check.ts <id>|--all   # validate a company file and confirm every value on its cited page
npx tsx scripts/format-companies.ts <id>|--all  # canonical one-record-per-line layout
npx tsx scripts/peer-coverage.ts      # which industries/metrics have a peer median (NODE_OPTIONS=--conditions=react-server)
npx tsx scripts/spot-check-sample.ts 30 <seed>  # random values for a person to verify by eye
```

Tests always use a temporary data directory, never `data/benchmark.db`.
