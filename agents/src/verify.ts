import { parseAbi, type Address, type PublicClient } from "viem";
import { BPS, payoffExact, type PayoffDsl } from "./dsl.js";

export const payoffAbi = parseAbi([
  "function payoffPerNote(uint256[] fixings) view returns (uint256)",
  "function notional() view returns (uint256)",
  "function initialLevel() view returns (uint256)",
]);
export const noteAbi = parseAbi(["function observationDates() view returns (uint64[])"]);

export type Mismatch = { fixingsBps: string[]; dsl: string; onchain: string };
export type Verification = { ok: boolean; reason: string; scenarios: number; mismatches: Mismatch[] };

export function criticalLevels(dsl: PayoffDsl, initialLevel: bigint): bigint[] {
  const levels = new Set<bigint>();
  for (let b = 0n; b <= 20_000n; b += 250n) levels.add((initialLevel * b) / BPS);
  const edges = [dsl.knockIn?.barrierBps, dsl.knockIn?.strikeBps, dsl.knockOut?.levelBps, 10_000].filter((x): x is number => x !== undefined);
  for (const edge of edges) {
    const exact = (initialLevel * BigInt(edge)) / BPS;
    for (const delta of [-1n, 0n, 1n]) if (exact + delta >= 0n) levels.add(exact + delta);
  }
  return [...levels].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function scenarioGrid(dsl: PayoffDsl, initialLevel: bigint, observations: number): bigint[][] {
  const levels = criticalLevels(dsl, initialLevel);
  const finals = [9_000n, 10_000n, 11_000n].map((b) => (initialLevel * b) / BPS);
  const grid: bigint[][] = [];
  for (const level of levels) {
    grid.push(Array(observations).fill(level));
    if (observations > 1) {
      for (const final of finals) grid.push([...Array(observations - 2).fill(initialLevel), level, final]);
      grid.push([...Array(observations - 1).fill(initialLevel), level]);
    }
  }
  return grid;
}

export async function verify(client: PublicClient, dsl: PayoffDsl, payoff: Address, note: Address): Promise<Verification> {
  const [notional, initialLevel, dates] = await Promise.all([
    client.readContract({ address: payoff, abi: payoffAbi, functionName: "notional" }),
    client.readContract({ address: payoff, abi: payoffAbi, functionName: "initialLevel" }),
    client.readContract({ address: note, abi: noteAbi, functionName: "observationDates" }),
  ]);
  if (dsl.observationCount !== dates.length) {
    return { ok: false, reason: `observation count ${dsl.observationCount} vs ${dates.length} onchain`, scenarios: 0, mismatches: [] };
  }
  if (BigInt(dsl.denominationUsdc) * 1_000_000n !== notional) {
    return { ok: false, reason: `denomination ${dsl.denominationUsdc} USDC vs ${notional} onchain`, scenarios: 0, mismatches: [] };
  }

  const grid = scenarioGrid(dsl, initialLevel, dates.length);
  const results = await client.multicall({
    contracts: grid.map((fixings) => ({ address: payoff, abi: payoffAbi, functionName: "payoffPerNote" as const, args: [fixings] as const })),
    batchSize: 4_096,
  });
  const mismatches: Mismatch[] = [];
  grid.forEach((fixings, i) => {
    const onchain = results[i].status === "success" ? (results[i].result as bigint) : undefined;
    const expected = payoffExact(dsl, initialLevel, fixings);
    if (onchain === undefined || onchain !== expected) {
      mismatches.push({
        fixingsBps: fixings.map((f) => ((Number(f) / Number(initialLevel)) * 100).toFixed(4) + "%"),
        dsl: (Number(expected) / 1e6).toFixed(6),
        onchain: onchain === undefined ? "reverted" : (Number(onchain) / 1e6).toFixed(6),
      });
    }
  });
  return {
    ok: mismatches.length === 0,
    reason: mismatches.length === 0 ? `DSL matches payoffPerNote on ${grid.length} scenarios` : `${mismatches.length}/${grid.length} scenarios differ from payoffPerNote`,
    scenarios: grid.length,
    mismatches: mismatches.slice(0, 5),
  };
}
