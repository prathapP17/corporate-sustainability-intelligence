# Research protocol: adding a company

How a curated company file (`data/companies/<id>.json`) is researched. It applies to people and to automated
research agents. The data rules in [METHODOLOGY.md](METHODOLOGY.md) and [DATA_MODEL.md](DATA_MODEL.md) always win.

## Non-negotiable rules

- **Never invent a figure, page, wording, coordinate, ticker, target or framework.** If something cannot be found
  in the company's own documents, record it as a gap.
- **Every disclosed number has a source and a page** (`"PDF p.N"`), or a spreadsheet cell (`"Sheet!E12"`), or a
  URL section for web pages.
- **Missing is never zero.** Use the four states: `disclosed`, `not_disclosed` (the company explicitly says it does
  not report it, or answers "-" / "not applicable"), `not_found` (the report was searched and the value is absent),
  `not_assessed` (not researched).
- **Never combine incompatible boundaries, methods or periods.** Never add a subsidiary's figure to the group
  figure, or let a subsidiary's figure stand in for the group.
- **Use only primary documents** for values: the company's own sustainability report, ESG data book, integrated or
  annual report, regulatory filing (BRSR, 10-K, EDINET), or the company's own web data pages. News articles, CDP
  scores, rating agencies, Wikipedia and data aggregators are never a source for values.

## Steps

1. **Find the latest report** on the company's own website. Prefer the document with the environmental data
   tables (an ESG data book or a performance-data annex) over a narrative report. If the latest report does not
   yet exist (November 2026), use the most recent one available.
2. **Download it** to `data/external/reports/<id>/<source-id>.pdf` (or `.xlsx`). Use plain `curl -L` with a
   standard browser user-agent. If curl is refused (for example an Akamai 403) but the document is public, it may
   be fetched with the WebFetch tool and its saved copy used (approved by the user on 2026-11-25). The built-in
   browser can display a PDF but cannot save one; if only the browser reaches it, record the URL in a
   `blocked_source` gap so a person can save the file. Never solve or get past a CAPTCHA, a "checking your browser" challenge page or a login. If the site
   still refuses, try another official copy of the same document (for example the stock-exchange filing). If none
   works, record the company as `profile_only` with a `blocked_source` gap.
3. **Record the download** in `data/external/reports/<id>/manifest.json`:
   `[{ "source": "<source-id>", "file": "<source-id>.pdf", "url": "...", "bytes": N, "sha256": "...", "pageOffset": 0 }]`.
   `pageOffset` is the PDF page minus the printed page. Citations should use PDF pages anyway.
4. **Extract the text:** `npx tsx scripts/extract-text.ts data/external/reports/<id>/<source-id>.pdf`. This writes
   `<file>.txt` with `=== PDF p.N ===` page markers. Search it with grep and read the data-table pages.
5. **Write the company file** (structure below).
6. **Check it:** `npx tsx scripts/research-check.ts <id>`. It validates the file and confirms that every reported
   number, and every fragment of its `reportedWording`, appears on the cited page of the local copy. Fix every
   failure by correcting the citation or the value. Never "fix" a failure by changing the value to something the
   report does not say. If a value cannot be confirmed on any page, remove it and record a data gap. Repeat until
   the check prints `OK`.
7. **Format it:** `npx tsx scripts/format-companies.ts <id>` rewrites the file in the canonical one-record-per-line
   layout (content unchanged).

## The company file

Copy the structure of `data/companies/apple.json` (full consolidated report) or `data/companies/reliance.json`
(standalone BRSR filing). The schema is `src/lib/schema/company.ts`, enums are in `src/lib/schema/enums.ts`, and
metrics and their accepted units are in `src/lib/metrics/dictionary.ts`.

### Profile

- `id`: lowercase, matching the file name (`hp-inc`, `schneider-electric`).
- `legalName` and `listings` (exchange and ticker) as stated in the report or on the company's investor pages.
- `hq`: headquarters city and country from the report. `lat`/`lon` are approximate city-centre coordinates of that
  city (2 decimals), used only to place the company on the map.
- `region`: one of `Americas`, `Europe`, `Asia-Pacific`, `South Asia`, `Middle East & Africa`.
- `industry`: `gics` is a short description of the industry; `sasb` is `"<SASB industry name> (<code>)"`; and
  `sasbCodes` holds the code(s). Use only codes listed in `src/lib/industry.ts`. If the company clearly spans
  several industries, list them all and do not set `primarySasb`; the validator will flag it for review.
- `peerGroup`: `tech_hardware_semis` (TC-HW, TC-SC), `software_it` (TC-SI), `autos_industrials` (TR-AU, RT-IG,
  RT-EE), `consumer_staples` (FB-PF, CG-HP), `energy_conglomerates` (EM-RM, RT-CH).
- `fiscalYear`: describes the period the **metrics** cover. If environmental data is reported by calendar year
  while the financial year differs, use `end: "12-31"` and say so in the note. `end` as MM-DD; `labelConvention` is `end_year` for the US, Europe and India (FY2025 ends in 2025)
  and `start_year` for the Japanese April–March convention (FY2025 = Apr 2025–Mar 2026). Write a `note` that says
  what the report calls the period.

### Metrics

Record all eight **core metrics** for the latest reported year:

- `ghg_scope1`, `ghg_scope2_market`, `ghg_scope2_location`, `ghg_scope3_total`;
- `energy_total`, `renewable_electricity_share`, `water_withdrawal`, `waste_total`.

Record also, where the report gives them:

- the **prior year(s)** printed in the same table;
- `water_consumption` and `waste_diversion_rate`;
- Scope 3 categories (`ghg_scope3_c1` … `ghg_scope3_c15`);
- the industry metrics in the dictionary that apply to the company's SASB code.

For each value:

- `value` and `unit` **as printed**. Map the printed unit to an accepted unit label without scaling: "1,000 t-CO2e"
  → `ktCO2e`, "metric tons CO2e" → `tCO2e`, "megalitres" → `ML`, "thousand m³" → `thousand m3`. If the printed unit
  has no accepted label, record a data gap instead of converting.
- `page`: `"PDF p.N"` from the page markers. A printed page may be added in front: `"p.76 (PDF p.78)"`.
- `reportedWording`: copied **verbatim from the extracted .txt line** (not from memory), with table cells separated
  by ` | ` and omitted parts by `...`. Include the row label and the number.
- `scope2Method`: `market` or `location` on every Scope 2 entry, only as the report states it for that figure. A
  total whose method is not stated, or that adds components measured with different methods, is not recorded as
  either: use `not_found` with a note and describe it in a data gap.
- `boundary`: `consolidated_group` when the figure covers the whole group; `parent_only` for standalone-entity
  filings (such as BRSR); `subsidiary_only`; or `not_stated`. Set `coverage` when the report says the figure covers
  only part of operations (for example "manufacturing sites only").
- `consolidation`: `operational_control`, `financial_control` or `equity_share` only as the report states it
  (methodology note); otherwise `not_stated`.
- `assurance`: level and provider from the assurance statement, and which indicators it covers. Assurance not
  mentioned → `not_stated`.
- `status: "derived"` only for a simple arithmetic combination of printed figures (for example the sum of reported
  energy lines when no total is printed), with the method and components in `note`. A reported total is always
  preferred. Never sum Scope 3 categories into a total when the report gives no total; record the categories and set
  the total as `not_disclosed` or `not_found`.
- `renewable_electricity_share`: only a printed percentage of electricity (not of total energy). If only MWh figures
  are printed, a derived share is allowed, with its method in the note.
- Values that appear only as chart labels may be recorded only when the label itself names the metric and year.
  Never assign chart labels to categories or years by legend order or position; record a data gap instead.
- A metric you searched for and did not find gets `not_found` with a `note` naming what was searched (for example
  "No total waste in the data tables pp.80-82"). A metric the company explicitly omits gets `not_disclosed`.
- Restated prior-year values: use the latest report's figure and say so in `note`.

### Everything else

- `sources`: one entry per document used, with `url`, `accessed` (today), `reportingYear`, `verificationClass`
  (`primary_document`), and `notes` (page-numbering quirks, number formats).
- `reports`: one per reporting year covered, with assurance.
- `targets`: never invent a target year, baseline or value to satisfy the schema. A goal the report states without a
  year is recorded in `narratives`/`initiatives` or as a data gap, not as a target. Climate, energy, water and waste targets, with baseline year, target year, value and page.
  `validation: "sbti_validated"` only when the report says the targets are validated or approved by the SBTi.
  Net-zero targets use `type: "net_zero"`.
- `frameworks`: GRI, TCFD, SASB, ISSB, ESRS, CDP, BRSR, SSBJ or TNFD, only where the report says it uses them, with
  the page.
- `dataGaps`: anything ambiguous, missing, a boundary mismatch, or a blocked source, with the page.
- `comparabilityNotes`: anything a reader must know before comparing (market-based method choices, different
  boundaries for different metrics, restatements, fiscal-year quirks).
- `researchStatus`: `detailed` when every core metric has a researched state (`disclosed`, `not_disclosed` or
  `not_found`) for the latest year from a primary document; the validator enforces this. Otherwise use `partial`,
  or `profile_only` when no document could be read. `researchNotes` says which document and pages were used.
- `lastReviewed`: today.
