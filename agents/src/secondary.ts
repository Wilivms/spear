import type { Mandate } from "./chain.js";
import type { AgentProfile } from "./profiles.js";

export const POOL_FEE = 0.997;
export const NOTE_STEP = 0.01;

export type PoolReserves = { notes: number; usdc: number };

export type SecondaryPlan =
  | { action: "buy"; notes: number; maxUsdcIn: number; cost: number; averagePrice: number; marginalAfter: number; limit: number; reason: string }
  | { action: "skip"; reason: string; short: string; limit?: number; askWithFee?: number };

export function reservesFrom(sqrtPriceX96: bigint, liquidity: bigint, noteIsToken0: boolean, noteDecimals = 18, usdcDecimals = 6): PoolReserves {
  const sqrt = Number(sqrtPriceX96) / 2 ** 96;
  const l = Number(liquidity);
  const amount0 = l / sqrt;
  const amount1 = l * sqrt;
  const [noteRaw, usdcRaw] = noteIsToken0 ? [amount0, amount1] : [amount1, amount0];
  return { notes: noteRaw / 10 ** noteDecimals, usdc: usdcRaw / 10 ** usdcDecimals };
}

export const askWithFee = (pool: PoolReserves) => pool.usdc / pool.notes / POOL_FEE;
export const costOf = (pool: PoolReserves, notes: number) => (pool.usdc * notes) / (pool.notes - notes) / POOL_FEE;
export const marginalAfter = (pool: PoolReserves, notes: number) => (pool.usdc * pool.notes) / (pool.notes - notes) ** 2 / POOL_FEE;

export function notesUpTo(pool: PoolReserves, limit: number) {
  const ask = askWithFee(pool);
  if (ask >= limit) return 0;
  const exact = pool.notes * (1 - Math.sqrt(ask / limit));
  return Math.floor(exact / NOTE_STEP + 1e-9) * NOTE_STEP;
}

export function planSecondary(params: {
  profile: AgentProfile;
  productName: string;
  riskClass: number;
  fairValue: number;
  mandate?: Mandate;
  usedNotionalUsdc: number;
  budgetUsdc: number;
  nowSeconds: number;
  pool: PoolReserves;
}): SecondaryPlan {
  const { profile, productName, riskClass, fairValue, mandate, pool } = params;
  const skip = (reason: string, short = reason, extra: { limit?: number; askWithFee?: number } = {}): SecondaryPlan => ({ action: "skip", reason, short, ...extra });
  if (!mandate) return skip("no mandate in ENS");
  if (BigInt(params.nowSeconds) > mandate.expiry) return skip("mandate expired");
  if (riskClass > mandate.maxRiskClass) return skip(`risk class ${riskClass} above mandate ${mandate.maxRiskClass}`);
  const limit = fairValue * (1 - profile.marginBps / 10_000);
  const ask = askWithFee(pool);
  if (ask >= limit) {
    return skip(`pool asks ${ask.toFixed(2)} with the 0.3% fee, above my limit ${limit.toFixed(2)} (fair value ${fairValue.toFixed(2)} minus ${profile.marginBps} bps)`, `pool ${ask.toFixed(2)} > limit ${limit.toFixed(2)}`, { limit, askWithFee: ask });
  }
  const upTo = notesUpTo(pool, limit);
  if (upTo <= 0) {
    return skip(`pool asks ${ask.toFixed(2)} with the 0.3% fee, already at my limit ${limit.toFixed(2)}: less than ${NOTE_STEP} note fits under it`, `pool ${ask.toFixed(2)} at limit ${limit.toFixed(2)}`, { limit, askWithFee: ask });
  }
  const room = Math.min(Number(mandate.maxNotional) / 1e6 - params.usedNotionalUsdc, params.budgetUsdc);
  let notes = upTo;
  while (notes > 0 && costOf(pool, notes) > room) notes = Math.round((notes - NOTE_STEP) * 100) / 100;
  if (notes <= 0) return skip(`no room left: ${room.toFixed(2)} USDC under the mandate and the approved budget`, "no room left under the mandate and budget", { limit, askWithFee: ask });
  const cost = costOf(pool, notes);
  const marginal = marginalAfter(pool, notes);
  return {
    action: "buy",
    notes,
    cost,
    averagePrice: cost / notes,
    marginalAfter: marginal,
    limit,
    maxUsdcIn: Math.floor(notes * limit * 1e6) / 1e6,
    reason: `buy ${notes.toFixed(2)} ${productName} for about ${cost.toFixed(2)} USDC: the marginal price rises from ${ask.toFixed(2)} to ${marginal.toFixed(2)}, and I stop there because my limit is ${limit.toFixed(2)} (fair value ${fairValue.toFixed(2)} minus ${profile.marginBps} bps)`,
  };
}
