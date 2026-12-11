/**
 * CLI: writes a markdown sample of randomly chosen disclosed, reported
 * values (company, metric, value, source URL, page, quoted wording) for a
 * person to verify against the source document by eye.
 *
 *   npx tsx scripts/spot-check-sample.ts [count=30] [seed=1] > docs/SPOT-CHECK.md
 */
import { loadCompanies } from "../src/lib/data/load";
import { resolveMetric } from "../src/lib/schema/validate";

const count = Number(process.argv[2] ?? 30);
let seed = Number(process.argv[3] ?? 1) >>> 0;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

const { companies } = loadCompanies();
const pool: { company: string; id: string; line: string }[] = [];
for (const c of companies) {
  if (c.researchStatus !== "detailed") continue;
  for (const raw of c.metrics) {
    const m = resolveMetric(c, raw);
    if (m.state !== "disclosed" || m.status === "derived" || m.value === undefined || !m.reportedWording) continue;
    const src = c.sources.find((s) => s.id === m.source);
    pool.push({
      company: c.profile.name,
      id: c.profile.id,
      line: `| ${c.profile.name} | ${m.metric} ${m.year} | ${m.value.toLocaleString("en-US")} ${m.unit ?? ""} | ${m.page} | ${m.reportedWording.replace(/\|/g, "¦").slice(0, 110)} | ${src?.url ?? ""} |`,
    });
  }
}
const picked: typeof pool = [];
const seen = new Set<string>();
while (picked.length < Math.min(count, pool.length)) {
  const p = pool[Math.floor(rnd() * pool.length)];
  if (seen.has(p.line)) continue;
  seen.add(p.line);
  picked.push(p);
}
picked.sort((a, b) => a.company.localeCompare(b.company));
console.log(`# Spot-check sample\n\n${picked.length} values chosen at random (seed ${process.argv[3] ?? 1}) from ${pool.length} reported values in detailed company files. Each already passed \`scripts/research-check.ts\` (number and wording found on the cited page of the downloaded report); this sample is for a person to confirm by eye against the source. Wording is shortened and the pipe character is shown as ¦.\n`);
console.log("| Company | Metric / year | Value | Page | Quoted wording | Source |\n|---|---|---|---|---|---|");
for (const p of picked) console.log(p.line);
