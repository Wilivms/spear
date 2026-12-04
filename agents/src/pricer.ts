import { payoffFloat, type PayoffDsl } from "./dsl.js";

export const YEAR_SECONDS = 365 * 24 * 3600;

export type MarketAssumptions = { vol: number; rate: number };

export type PricingInput = {
  dsl: PayoffDsl;
  spotRelative: number;
  observationTimes: number[];
  market: MarketAssumptions;
  paths?: number;
  seed?: number;
};

export type PricingResult = { fairValue: number; stdError: number; paths: number; maturityYears: number };

export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(uniform: () => number) {
  let spare: number | undefined;
  return () => {
    if (spare !== undefined) {
      const value = spare;
      spare = undefined;
      return value;
    }
    let u = 0;
    while (u === 0) u = uniform();
    const v = uniform();
    const radius = Math.sqrt(-2 * Math.log(u));
    spare = radius * Math.sin(2 * Math.PI * v);
    return radius * Math.cos(2 * Math.PI * v);
  };
}

export function observationTimes(dates: readonly (number | bigint)[], nowSeconds: number, timeScale = 1): number[] {
  return dates.map((date) => Math.max(0, ((Number(date) - nowSeconds) * timeScale) / YEAR_SECONDS));
}

export function price(input: PricingInput): PricingResult {
  const { dsl, spotRelative, observationTimes: times, market } = input;
  const paths = input.paths ?? 20_000;
  const normal = gaussian(mulberry32(input.seed ?? 42));
  const drift = (dt: number) => (market.rate - 0.5 * market.vol * market.vol) * dt;
  const maturity = times[times.length - 1];
  let sum = 0;
  let sumSquares = 0;

  for (let i = 0; i < paths / 2; i++) {
    const shocks = times.map(() => normal());
    for (const sign of [1, -1]) {
      let level = spotRelative;
      let previous = 0;
      const fixings = times.map((t, k) => {
        const dt = t - previous;
        previous = t;
        if (dt > 0) level *= Math.exp(drift(dt) + market.vol * Math.sqrt(dt) * sign * shocks[k]);
        return level;
      });
      const value = payoffFloat(dsl, fixings);
      sum += value;
      sumSquares += value * value;
    }
  }
  const mean = sum / paths;
  const variance = Math.max(0, sumSquares / paths - mean * mean);
  const discount = Math.exp(-market.rate * maturity);
  return { fairValue: mean * discount, stdError: (Math.sqrt(variance / paths)) * discount, paths, maturityYears: maturity };
}

export function normalCdf(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? 1 - tail : tail;
}

export function blackScholesCall(spot: number, strike: number, years: number, vol: number, rate: number) {
  if (years <= 0) return Math.max(0, spot - strike);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * vol * vol) * years) / (vol * Math.sqrt(years));
  const d2 = d1 - vol * Math.sqrt(years);
  return spot * normalCdf(d1) - strike * Math.exp(-rate * years) * normalCdf(d2);
}
