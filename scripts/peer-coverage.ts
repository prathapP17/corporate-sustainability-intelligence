/**
 * CLI: for each SASB industry and core metric, how many companies pass the
 * comparability engine and enter a peer median. Reads the built read model.
 *
 *   npx tsx scripts/peer-coverage.ts
 */
import { latestCells } from "../src/lib/data/views";
import { peerMedian, MIN_PEERS_FOR_MEDIAN } from "../src/lib/scoring/peer";
import { SASB_INDUSTRIES } from "../src/lib/industry";
import { METRICS } from "../src/lib/metrics/dictionary";

const { companies, cells } = latestCells();
const core = METRICS.filter((m) => m.core);
const industries = Object.keys(SASB_INDUSTRIES).filter((code) => companies.some((c) => c.primarySasb === code));
console.log(`Peer medians need ${MIN_PEERS_FOR_MEDIAN}+ comparable values. Cells = companies with a value that enters the median.\n`);
console.log(["industry", "companies", ...core.map((m) => m.id.replace(/^ghg_/, "").replace("renewable_electricity_share", "renew").replace("water_withdrawal", "water"))].join("\t"));
let possible = 0;
let total = 0;
for (const code of industries) {
  const inInd = companies.filter((c) => c.primarySasb === code);
  const row: string[] = [code, String(inInd.length)];
  for (const m of core) {
    const vals = cells.filter((c) => c.metricId === m.id && c.state === "disclosed" && c.industry === code);
    const r = peerMedian(vals as never, { industry: code });
    total++;
    if (r.median !== null) possible++;
    row.push(r.median !== null ? `${r.n}` : `-(${r.included.length})`);
  }
  console.log(row.join("\t"));
}
console.log(`\n${possible} of ${total} industry × core-metric combinations have a peer median.`);
