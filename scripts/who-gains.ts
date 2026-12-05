import { ISSUER_MARKUP, ISSUER_SOURCE, gains, type GainsRow } from "../agents/src/replay.js";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPLAY_FILE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "web", "src", "lib", "demo", "run5.json");

const usd = (x: number) => x.toFixed(2);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function gainsTable(rows: GainsRow[]) {
  const head = ["Note", "Fair value alpha / beta / rogue", "Clearing (run 5)", `Issuer price (mean fair value + ${ISSUER_MARKUP * 100}%)`, "Buyer pays less than the issuer price by", "Clearing below mean fair value by"];
  const lines = rows.map((r) => [
    r.name,
    [r.fairValues.alpha, r.fairValues.beta, r.fairValues.rogue].map(usd).join(" / "),
    usd(r.clearing),
    usd(r.issuerPrice),
    `${usd(r.savingPerNote)} USDC (${pct(r.savingPercent)})`,
    pct(r.belowFairPercent),
  ]);
  return [head, head.map(() => "---"), ...lines].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = JSON.parse(readFileSync(REPLAY_FILE, "utf8"));
  console.log(gainsTable(gains(data)));
  console.log(`\nIssuer markup: ${ISSUER_SOURCE.cite}, ${ISSUER_SOURCE.claim} (${ISSUER_SOURCE.url}).`);
}
