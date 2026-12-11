/**
 * CLI: evidence check for curated company files (rule 1 and the
 * "every value passes evidence verification" rule).
 *
 *   npx tsx scripts/research-check.ts <company-id> [...more]   # or --all
 *
 * For each company it:
 *   1. validates the file (schema + data rules), exactly as `npm run validate`;
 *   2. for every DISCLOSED, REPORTED numeric value, opens the local copy of the
 *      cited source and confirms the number appears on the cited page;
 *   3. confirms every fragment of `reportedWording` (cells separated by "|",
 *      omissions by "...") appears on that page.
 *
 * Local copies are listed in manifests (git-ignored, never committed):
 *   data/external/reports/<company-id>/manifest.json
 *   data/external/eval/manifest.json
 * Each entry: { source, file, url, sha256, bytes, pageOffset? }. `file` is
 * relative to the manifest. pageOffset converts printed page numbers
 * ("p.76") to PDF pages (PDF page = printed + offset); citations of the form
 * "PDF p.N" are used as they are.
 *
 * Derived values (status "derived") are not number-checked (they do not appear
 * in the source by definition) and are listed separately. Values whose source
 * has no local copy are reported as "unchecked". Exit code 1 when any value
 * fails or the file is invalid.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defaultDataDir, loadPeerGroups } from "../src/lib/data/load";
import { validateCompany, resolveMetric } from "../src/lib/schema/validate";
import type { CompanyFile } from "../src/lib/schema/company";
import { extractPdfPages, pagesToMarkedText } from "../src/lib/extract/pdf-text";
import { xhtmlToMarkedText } from "../src/lib/extract/xhtml-text";
import ExcelJS from "exceljs";

interface ManifestEntry {
  source: string;
  file: string;
  url?: string;
  sha256?: string;
  bytes?: number;
  pageOffset?: number;
}

interface LocalDoc {
  entry: ManifestEntry;
  /** Spreadsheets only: sheet name (normalised) → row number → cells. */
  sheets?: Map<string, Map<number, { col: string; value: unknown; text: string }[]>>;
  /** page number → normalised text; key 0 holds the whole document for non-paged files. */
  pages: Map<number, string>;
  paged: boolean;
}

const dataDir = defaultDataDir();
const externalDir = path.join(dataDir, "external");

function readManifests(companyId: string): ManifestEntry[] {
  const out: ManifestEntry[] = [];
  const files = [path.join(externalDir, "reports", companyId, "manifest.json"), path.join(externalDir, "eval", "manifest.json")];
  for (const f of files) {
    if (!existsSync(f)) continue;
    const raw = JSON.parse(readFileSync(f, "utf8")) as ManifestEntry[];
    for (const e of raw) out.push({ ...e, file: path.join(path.dirname(f), e.file) });
  }
  return out;
}

/** Lower-case, unify dashes/quotes/spaces, collapse whitespace. */
export function norm(s: string): string {
  return s
    .normalize("NFKC")
    // Invisible control/format characters that PDF text layers leave next to footnote markers.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[     ]/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

async function loadDoc(entry: ManifestEntry): Promise<LocalDoc | null> {
  if (!existsSync(entry.file)) return null;
  if (/\.xlsx$/i.test(entry.file)) return loadWorkbook(entry);
  const cache = `${entry.file}.txt`;
  let marked: string;
  if (existsSync(cache)) marked = readFileSync(cache, "utf8");
  else if (/\.pdf$/i.test(entry.file)) {
    marked = pagesToMarkedText(await extractPdfPages(entry.file));
    writeFileSync(cache, marked, "utf8");
  } else if (/\.x?html?$/i.test(entry.file)) {
    marked = xhtmlToMarkedText(readFileSync(entry.file, "utf8"));
    writeFileSync(cache, marked, "utf8");
  } else if (/\.(txt|csv)$/i.test(entry.file)) {
    marked = readFileSync(entry.file, "utf8");
  } else return null;

  const pages = new Map<number, string>();
  const parts = marked.split(/\n=== (?:PDF p\.|XHTML page )(\d+) ===\n/);
  if (parts.length > 1) {
    for (let i = 1; i < parts.length; i += 2) pages.set(Number(parts[i]), norm(parts[i + 1] ?? ""));
    return { entry, pages, paged: true };
  }
  pages.set(0, norm(marked));
  return { entry, pages, paged: false };
}

/** cell.text can throw on merged or null cells in exceljs. */
function safeText(cell: { text?: string }, value: unknown): string {
  try {
    return cell.text ?? String(value ?? "");
  } catch {
    return value == null ? "" : String(value);
  }
}

async function loadWorkbook(entry: ManifestEntry): Promise<LocalDoc> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(entry.file);
  const sheets: NonNullable<LocalDoc["sheets"]> = new Map();
  const pages = new Map<number, string>();
  const all: string[] = [];
  wb.eachSheet((ws) => {
    const rows = new Map<number, { col: string; value: unknown; text: string }[]>();
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      const cells: { col: string; value: unknown; text: string }[] = [];
      row.eachCell({ includeEmpty: false }, (cell) => {
        const v = cell.value as unknown;
        const value = v && typeof v === "object" && "result" in (v as object) ? (v as { result: unknown }).result : v;
        cells.push({ col: cell.address.replace(/\d+$/, ""), value, text: safeText(cell, value) });
      });
      rows.set(r, cells);
      all.push(cells.map((c) => c.text).join(" | "));
    });
    sheets.set(norm(ws.name), rows);
  });
  pages.set(0, norm(all.join("\n")));
  return { entry, pages, paged: false, sheets };
}

/** Sheet and cell a spreadsheet citation points at ("Sheet!E12", "'GHG data'!E12"). */
export function citedCell(page: string): { sheet: string; col: string; row: number } | null {
  const m = page.match(/(?:'([^']+)'|([^\s'!,;()]+))!\$?([A-Z]{1,3})\$?(\d+)/);
  return m ? { sheet: norm(m[1] ?? m[2]), col: m[3], row: Number(m[4]) } : null;
}

function decimals(v: number): number {
  const s = String(v);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

/** PDF pages a citation points at, or null when the citation has no page number. */
export function citedPages(page: string, offset = 0): number[] | null {
  const out: number[] = [];
  const pdf = [...page.matchAll(/PDF pp?\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/gi)];
  const ranges = pdf.length ? pdf.map((m) => [Number(m[1]), Number(m[2] ?? m[1]), 0] as const) : [...page.matchAll(/\bpp?\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/gi)].map((m) => [Number(m[1]), Number(m[2] ?? m[1]), offset] as const);
  for (const [a, b, off] of ranges) for (let n = a; n <= Math.min(b, a + 10); n++) out.push(n + off);
  return out.length ? out : null;
}

function groupInt(digits: string, sep: string, indian = false): string {
  if (!indian) return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, sep);
  return `${rest}${sep}${last3}`;
}

/** Every common way the number may be printed. */
export function numberForms(v: number): string[] {
  const forms = new Set<string>();
  const neg = v < 0;
  const abs = Math.abs(v);
  for (let dp = 0; dp <= 8; dp++) {
    const fixed = abs.toFixed(dp);
    if (Number(fixed) !== Number(abs.toPrecision(15))) continue;
    const [int, frac] = fixed.split(".");
    for (const [sep, dec] of [[",", "."], ["", "."], [" ", "."], [".", ","], [" ", ","], ["", ","], ["'", "."]] as const) {
      forms.add(groupInt(int, sep) + (frac ? dec + frac : ""));
    }
    forms.add(groupInt(int, ",", true) + (frac ? "." + frac : ""));
  }
  return [...forms].map((f) => (neg ? `-${f}` : f)).concat(neg ? [...forms] : []);
}

function containsNumber(text: string, v: number): boolean {
  if (matchNumber(text, v)) return true;
  // Text layers sometimes split a number ("9,51 1"); retry with spaces removed (cells keep their "|").
  return matchNumber(text.replace(/ /g, ""), v);
}

function matchNumber(text: string, v: number): boolean {
  for (const f of numberForms(v)) {
    const esc = f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Not part of a longer number on either side.
    if (new RegExp(`(?<![\\d.,])${esc}(?![\\d]|[.,]\\d)`).test(text)) return true;
  }
  return false;
}

export function wordingFragments(w: string): string[] {
  return w
    .split(/\||\.\.\.|…/)
    .map((s) => norm(s).trim())
    .filter((s) => s.length >= 2);
}

function containsFragment(text: string, frag: string): boolean {
  if (text.includes(frag)) return true;
  // PDF text layers often split or join words; compare without spaces as a fallback.
  return text.replace(/ /g, "").includes(frag.replace(/ /g, ""));
}

interface Result {
  company: string;
  invalid: string[];
  pass: number;
  fail: string[];
  derived: string[];
  unchecked: string[];
}

async function checkCompany(id: string): Promise<Result> {
  const file = path.join(dataDir, "companies", `${id}.json`);
  const res: Result = { company: id, invalid: [], pass: 0, fail: [], derived: [], unchecked: [] };
  if (!existsSync(file)) {
    res.invalid.push(`no file ${file}`);
    return res;
  }
  const { company, issues } = validateCompany(`data/companies/${id}.json`, JSON.parse(readFileSync(file, "utf8")), loadPeerGroups(dataDir));
  for (const i of issues) if (i.level === "error") res.invalid.push(`${i.path}: ${i.message}`);
  if (!company) return res;

  const manifest = readManifests(id);
  const docs = new Map<string, LocalDoc | null>();
  const getDoc = async (src: string) => {
    if (!docs.has(src)) {
      const e = manifest.find((m) => m.source === src);
      docs.set(src, e ? await loadDoc(e) : null);
    }
    return docs.get(src)!;
  };

  for (const raw of (company as CompanyFile).metrics) {
    const m = resolveMetric(company, raw);
    if (m.state !== "disclosed") continue;
    const label = `${m.metric} ${m.year}${m.scope2Method ? ` (${m.scope2Method})` : ""} = ${m.value ?? m.text ?? ""} ${m.unit ?? ""} @ ${m.page}`;
    if (m.status === "derived") {
      res.derived.push(label);
      continue;
    }
    const doc = m.source ? await getDoc(m.source) : null;
    if (!doc) {
      res.unchecked.push(`${label}: no local copy of source "${m.source}"`);
      continue;
    }
    if (doc.sheets) {
      const cell = citedCell(m.page ?? "");
      const rows = cell ? doc.sheets.get(cell.sheet) : undefined;
      const rowCells = cell && rows ? rows.get(cell.row) : undefined;
      const problems: string[] = [];
      if (!cell) problems.push("spreadsheet citation needs Sheet!CellRef");
      else if (!rows) problems.push(`no sheet "${cell.sheet}"`);
      else {
        const target = rowCells?.find((c) => c.col === cell.col);
        // Footnote marks (†, *, superscript digits, "(a)") after the number are not part of it.
        const num =
          typeof target?.value === "number"
            ? target.value
            : Number(String(target?.text ?? "").replace(/[\u2020\u2021*\u00b9\u00b2\u00b3\u2070-\u2079]+\s*$/u, "").replace(/\s*\([a-z0-9]\)\s*$/i, "").replace(/[, ]/g, ""));
        if (m.value !== undefined && !(Number.isFinite(num) && Math.abs(num - m.value) <= 0.5 * 10 ** -decimals(m.value) + 1e-9))
          problems.push(`cell ${cell.col}${cell.row} holds "${target?.text ?? "(empty)"}", not ${m.value}`);
        const rowText = norm((rowCells ?? []).map((c) => c.text).join(" | "));
        for (const frag of wordingFragments(m.reportedWording ?? "")) if (!containsFragment(rowText, frag)) problems.push(`wording "${frag}" not in row ${cell.row}`);
      }
      if (problems.length) res.fail.push(`${label}: ${problems.join("; ")}`);
      else res.pass++;
      continue;
    }
    let pageNums: number[];
    if (doc.paged) {
      // A saved web page is one "page": its citation names a section, not a page number.
      const cited = doc.pages.size === 1 ? [...doc.pages.keys()] : citedPages(m.page ?? "", doc.entry.pageOffset ?? 0);
      if (!cited) {
        res.fail.push(`${label}: citation has no page number`);
        continue;
      }
      pageNums = cited;
    } else pageNums = [0];
    const text = pageNums.map((n) => doc.pages.get(n) ?? "").join("\n");
    const problems: string[] = [];
    if (m.value !== undefined && !containsNumber(text, m.value)) {
      const elsewhere = [...doc.pages.entries()].filter(([, t]) => containsNumber(t, m.value!)).map(([n]) => n);
      problems.push(`value not on cited page${elsewhere.length ? ` (number appears on PDF p.${elsewhere.slice(0, 6).join(", ")})` : " (not found anywhere in the document)"}`);
    }
    for (const frag of wordingFragments(m.reportedWording ?? "")) {
      if (!containsFragment(text, frag)) problems.push(`wording "${frag}" not on cited page`);
    }
    if (problems.length) res.fail.push(`${label}: ${problems.join("; ")}`);
    else res.pass++;
  }
  return res;
}

async function main() {
  const args = process.argv.slice(2);
  const ids = args.includes("--all")
    ? readdirSync(path.join(dataDir, "companies"))
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(/\.json$/, ""))
        .sort()
    : args.filter((a) => !a.startsWith("--"));
  if (!ids.length) {
    console.error("usage: tsx scripts/research-check.ts <company-id> [...] | --all");
    process.exit(2);
  }
  const quiet = args.includes("--summary");
  let bad = 0;
  const totals = { pass: 0, fail: 0, derived: 0, unchecked: 0 };
  for (const id of ids) {
    const r = await checkCompany(id);
    totals.pass += r.pass;
    totals.fail += r.fail.length;
    totals.derived += r.derived.length;
    totals.unchecked += r.unchecked.length;
    const ok = !r.invalid.length && !r.fail.length;
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "FAIL"} ${id}: ${r.pass} verified, ${r.fail.length} failed, ${r.derived.length} derived (not number-checked), ${r.unchecked.length} unchecked${r.invalid.length ? `, ${r.invalid.length} validation errors` : ""}`);
    if (quiet && ok) continue;
    for (const x of r.invalid) console.log(`  INVALID   ${x}`);
    for (const x of r.fail) console.log(`  FAILED    ${x}`);
    if (!quiet) {
      for (const x of r.unchecked) console.log(`  UNCHECKED ${x}`);
      for (const x of r.derived) console.log(`  DERIVED   ${x}`);
    }
  }
  console.log(`\n${ids.length} companies: ${totals.pass} verified, ${totals.fail} failed, ${totals.derived} derived, ${totals.unchecked} unchecked; ${bad} with problems`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
