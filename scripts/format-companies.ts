/**
 * CLI: rewrite curated company files in the canonical layout (one record per
 * line), so hand- or agent-written files pass the byte-stability test.
 * Content is unchanged (checked by deep equality before writing).
 *
 *   npx tsx scripts/format-companies.ts <company-id> [...] | --all
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { defaultDataDir } from "../src/lib/data/load";
import { formatCompanyJson } from "../src/lib/data/format-json";

const dir = path.join(defaultDataDir(), "companies");
const args = process.argv.slice(2);
const ids = args.includes("--all") ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : args;
let changed = 0;
for (const id of ids) {
  const file = path.join(dir, `${id}.json`);
  const text = readFileSync(file, "utf8");
  const obj = JSON.parse(text);
  const out = formatCompanyJson(obj);
  if (!isDeepStrictEqual(JSON.parse(out), obj)) throw new Error(`${id}: formatting would change content`);
  if (out !== text) {
    writeFileSync(file, out, "utf8");
    changed++;
    console.log(`formatted ${id}`);
  }
}
console.log(`${ids.length} files checked, ${changed} reformatted`);
