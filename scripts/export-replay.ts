import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getAddress } from "viem";
import { ROOT, publicClient } from "./lib/env.js";
import { auctionAbi } from "../agents/src/chain.js";
import { PROFILES } from "../agents/src/profiles.js";
import { buildReplayData } from "../agents/src/replay.js";
import { REPLAY_FILE } from "./who-gains.js";

export const RUN_5 = "sepolia-demo-2026-12-05T00-37-45-624Z";

export const readRun = (runId = RUN_5) => readFileSync(resolve(ROOT, "agents", "logs", `${runId}.jsonl`), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

async function main() {
  const events = readRun();
  const deploy = events.find((e) => e.step === "deploy");
  const tickSpacing: Record<string, string> = {};
  const floorQ96: Record<string, string> = {};
  for (const [key, p] of Object.entries<any>(deploy.products)) {
    const read = (functionName: string) => publicClient.readContract({ address: getAddress(p.auction), abi: auctionAbi, functionName } as any) as Promise<bigint>;
    const [tick, floor, clearing] = await Promise.all([read("tickSpacing"), read("floorPrice"), read("clearingPrice")]);
    const logged = events.find((e) => e.step === "auction-closed" && e.product === key)?.clearingPrice;
    if (String(clearing) !== logged) throw new Error(`${key}: clearing ${clearing} onchain, ${logged} in the log`);
    tickSpacing[key] = String(tick);
    floorQ96[key] = String(floor);
  }
  const alpha = PROFILES[0];
  const data = buildReplayData(events, { tickSpacing, floorQ96 }, { ...alpha.market, marginBps: alpha.marginBps, seed: alpha.seed });
  writeFileSync(REPLAY_FILE, JSON.stringify(data, null, 2) + "\n");
  console.log(`wrote ${REPLAY_FILE}: ${data.notes.length} notes, ${data.fixings.length} fixings, clearing prices checked onchain`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
