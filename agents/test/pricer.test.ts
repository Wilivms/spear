import { describe, expect, it } from "vitest";
import { blackScholesCall, observationTimes, price, YEAR_SECONDS } from "../src/pricer.js";
import { CPN, FIN, KIRC } from "./fixtures.js";

const market = { vol: 0.2, rate: 0.04 };

describe("price", () => {
  it("prices the capital-protected note at the closed form (bond + 0.7 call)", () => {
    const closed = 100 * Math.exp(-0.04) + 70 * blackScholesCall(1, 1, 1, 0.2, 0.04);
    const result = price({ dsl: CPN, spotRelative: 1, observationTimes: [1], market, paths: 200_000 });
    expect(Math.abs(result.fairValue - closed)).toBeLessThan(3 * result.stdError + 0.05);
  });

  it("is deterministic for a given seed", () => {
    const a = price({ dsl: KIRC, spotRelative: 1, observationTimes: [0.25, 0.5, 1], market, seed: 7 });
    const b = price({ dsl: KIRC, spotRelative: 1, observationTimes: [0.25, 0.5, 1], market, seed: 7 });
    expect(a.fairValue).toBe(b.fairValue);
  });

  it("values the reverse convertible below par plus coupon and decreasing in volatility", () => {
    const low = price({ dsl: KIRC, spotRelative: 1, observationTimes: [0.25, 0.5, 1], market: { vol: 0.1, rate: 0.04 } });
    const high = price({ dsl: KIRC, spotRelative: 1, observationTimes: [0.25, 0.5, 1], market: { vol: 0.4, rate: 0.04 } });
    expect(low.fairValue).toBeLessThanOrEqual(108 * Math.exp(-0.04) + 1e-9);
    expect(high.fairValue).toBeLessThan(low.fairValue);
  });

  it("caps the shark fin below the uncapped note", () => {
    const fin = price({ dsl: FIN, spotRelative: 1, observationTimes: [0.25, 0.5, 1], market });
    const uncapped = price({ dsl: { ...FIN, knockOut: null }, spotRelative: 1, observationTimes: [0.25, 0.5, 1], market });
    expect(fin.fairValue).toBeLessThan(uncapped.fairValue);
    expect(fin.fairValue).toBeGreaterThan(100 * Math.exp(-0.04));
  });
});

describe("observationTimes with an injectable clock", () => {
  const start = 1_800_000_000;
  const dates = [start + 10 * 86_400, start + 20 * 86_400, start + 30 * 86_400];

  it("shrinks as the clock moves from today to +30 days", () => {
    for (let day = 0; day <= 30; day += 5) {
      const times = observationTimes(dates, start + day * 86_400);
      expect(times[2]).toBeCloseTo(((30 - day) * 86_400) / YEAR_SECONDS, 10);
      expect(times.every((t) => t >= 0)).toBe(true);
    }
  });

  it("applies the demo time scale", () => {
    expect(observationTimes([start + 3600], start, 2190)[0]).toBeCloseTo(0.25, 6);
  });

  it("prices an expired product at its intrinsic value", () => {
    const result = price({ dsl: CPN, spotRelative: 1.1, observationTimes: observationTimes([start], start + 86_400), market });
    expect(result.fairValue).toBeCloseTo(107, 6);
  });
});
