import { z } from "zod";

export const BPS = 10_000n;

const bps = z.number().int().min(0).max(100_000);

export const PayoffDsl = z.object({
  denominationUsdc: z.number().int().positive(),
  observationCount: z.number().int().min(1).max(12),
  couponBps: bps,
  protectionBps: bps,
  participationBps: bps,
  capBps: bps.nullable(),
  knockIn: z
    .object({
      barrierBps: bps,
      strikeBps: bps,
      observedOn: z.enum(["every_observation", "final_only"]),
    })
    .nullable(),
  knockOut: z
    .object({
      levelBps: bps,
      rebateBps: bps,
      observedOn: z.enum(["every_observation", "final_only"]),
    })
    .nullable(),
});

export type PayoffDsl = z.infer<typeof PayoffDsl>;

export function canonical(dsl: PayoffDsl): string {
  const sortKeys = (value: unknown): unknown =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortKeys(v)]))
      : value;
  return JSON.stringify(sortKeys(dsl));
}

function observed<T>(fixings: T[], on: "every_observation" | "final_only") {
  return on === "final_only" ? fixings.slice(-1) : fixings;
}

export function payoffExact(dsl: PayoffDsl, initialLevel: bigint, fixings: bigint[]): bigint {
  const notional = BigInt(dsl.denominationUsdc) * 1_000_000n;
  const final = fixings[fixings.length - 1];
  const coupon = (notional * BigInt(dsl.couponBps)) / BPS;

  if (dsl.knockOut) {
    const level = BigInt(dsl.knockOut.levelBps);
    if (observed(fixings, dsl.knockOut.observedOn).some((f) => f * BPS >= initialLevel * level)) {
      return (notional * (BPS + BigInt(dsl.knockOut.rebateBps))) / BPS + coupon;
    }
  }
  if (dsl.knockIn) {
    const barrier = BigInt(dsl.knockIn.barrierBps);
    const hit = observed(fixings, dsl.knockIn.observedOn).some((f) => f * BPS <= initialLevel * barrier);
    if (hit && final * BPS < initialLevel * BigInt(dsl.knockIn.strikeBps)) {
      return (notional * final) / initialLevel + coupon;
    }
  }
  let gain = final > initialLevel ? (notional * BigInt(dsl.participationBps) * (final - initialLevel)) / (BPS * initialLevel) : 0n;
  if (dsl.capBps !== null) {
    const cap = (notional * BigInt(dsl.capBps)) / BPS;
    if (gain > cap) gain = cap;
  }
  return (notional * BigInt(dsl.protectionBps)) / BPS + gain + coupon;
}

export function payoffFloat(dsl: PayoffDsl, relativeFixings: number[]): number {
  const n = dsl.denominationUsdc;
  const final = relativeFixings[relativeFixings.length - 1];
  const coupon = (n * dsl.couponBps) / 1e4;
  if (dsl.knockOut) {
    const level = dsl.knockOut.levelBps / 1e4;
    if (observed(relativeFixings, dsl.knockOut.observedOn).some((f) => f >= level)) {
      return (n * (1e4 + dsl.knockOut.rebateBps)) / 1e4 + coupon;
    }
  }
  if (dsl.knockIn) {
    const barrier = dsl.knockIn.barrierBps / 1e4;
    const hit = observed(relativeFixings, dsl.knockIn.observedOn).some((f) => f <= barrier);
    if (hit && final < dsl.knockIn.strikeBps / 1e4) return n * final + coupon;
  }
  let gain = final > 1 ? (n * dsl.participationBps * (final - 1)) / 1e4 : 0;
  if (dsl.capBps !== null) gain = Math.min(gain, (n * dsl.capBps) / 1e4);
  return (n * dsl.protectionBps) / 1e4 + gain + coupon;
}

export function riskClassOf(dsl: PayoffDsl): number {
  if (dsl.knockIn || dsl.protectionBps < 10_000) return 3;
  if (dsl.knockOut || dsl.capBps !== null) return 2;
  return 1;
}
