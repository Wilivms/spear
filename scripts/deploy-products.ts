import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { DEPLOYMENTS_PATH, ROOT, loadDeployments, rpcUrl, saveDeployments } from "./lib/env.js";
import { POOL_NOTES, sizeAuctions } from "./lib/sizing.js";

export type Schedule = {
  auctionStartDelayBlocks: number;
  auctionBlocks: number;
  firstObservationDelay: number;
  observationSpacing: number;
  timeScale: number;
};

export function deployProducts(schedule: Schedule, attempts = 3): Record<string, any> {
  try {
    return deployOnce(schedule);
  } catch (error) {
    if (attempts <= 1 || !(error instanceof Error) || !/script failed/.test(error.message)) throw error;
    return deployProducts(schedule, attempts - 1);
  }
}

function deployOnce(schedule: Schedule) {
  const mandates = Object.fromEntries(Object.entries<any>(loadDeployments().agents ?? {}).map(([name, a]) => [name, a.mandate]));
  const sizing = sizeAuctions(mandates);
  const out = resolve(ROOT, "deployments", `products-${Date.now()}.tmp.json`);
  const result = spawnSync(
    "forge",
    ["script", "script/Deploy.s.sol", "--rpc-url", rpcUrl(), "--broadcast", "--slow", "--no-storage-caching", "--gas-estimate-multiplier", process.env.SPEAR_GAS_MULTIPLIER ?? "1000"],
    {
      cwd: resolve(ROOT, "contracts"),
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      env: {
        ...process.env,
        CREATE_AUCTIONS: "true",
        AUCTION_START_DELAY_BLOCKS: String(schedule.auctionStartDelayBlocks),
        AUCTION_BLOCKS: String(schedule.auctionBlocks),
        FIRST_OBSERVATION_DELAY: String(schedule.firstObservationDelay),
        OBSERVATION_SPACING: String(schedule.observationSpacing),
        TIME_SCALE: String(schedule.timeScale),
        DEPLOYMENTS_FILE: out,
        POOL_NOTES: String(POOL_NOTES),
        ...Object.fromEntries(Object.entries(sizing).map(([key, s]) => [`AUCTION_NOTES_${key}`, String(s.auctionNotes)])),
      },
    },
  );
  if (result.status !== 0 || !existsSync(out)) {
    const tail = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.split("\n").filter((l) => /Error|error|revert|fail/i.test(l)).slice(-8).join("\n");
    throw new Error(`forge deploy failed:\n${tail}`);
  }
  const fresh = JSON.parse(readFileSync(out, "utf8"));
  rmSync(out);
  saveDeployments((d) => {
    if (d.products) {
      d.history ??= [];
      d.history.push({ oracle: d.oracle, strikeDate: d.strikeDate, products: d.products });
    }
    for (const [key, s] of Object.entries(sizing)) if (fresh.products?.[key]) fresh.products[key].expectedDemandUsdc = s.demandUsdc;
    Object.assign(d, fresh, { schedule });
  });
  return fresh;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const num = (name: string, fallback: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
  const fresh = deployProducts({
    auctionStartDelayBlocks: num("start-delay", 10),
    auctionBlocks: num("auction-blocks", 100),
    firstObservationDelay: num("first-observation", 3600),
    observationSpacing: num("spacing", 1800),
    timeScale: num("time-scale", 1),
  });
  console.log(`deployed to ${DEPLOYMENTS_PATH}:`, Object.fromEntries(Object.entries<any>(fresh.products).map(([k, p]) => [k, p.auction])));
}
