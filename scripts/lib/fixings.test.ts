import { describe, expect, it } from "vitest";
import { simulatePath } from "./fixings.js";

const initial = 5_000n * 10n ** 8n;
const strike = 1_800_000_000;

describe("simulatePath", () => {
  it("is deterministic and keyed by observation date", () => {
    const dates = [strike + 3600, strike + 7200, strike + 7200, strike + 10800];
    const a = simulatePath(initial, strike, dates, 0.2, 2920, 2026);
    expect(Object.keys(a)).toEqual(["1800003600", "1800007200", "1800010800"]);
    expect(simulatePath(initial, strike, dates, 0.2, 2920, 2026)).toEqual(a);
    expect(simulatePath(initial, strike, dates, 0.2, 2920, 7)).not.toEqual(a);
  });

  it("time travel: daily fixings over 30 days stay positive and spread with the horizon", () => {
    const dates = Array.from({ length: 30 }, (_, i) => strike + (i + 1) * 86_400);
    const spread = (scale: number) => {
      const finals = Array.from({ length: 200 }, (_, seed) => Number(Object.values(simulatePath(initial, strike, dates, 0.2, scale, seed)).at(-1)) / Number(initial));
      const mean = finals.reduce((s, x) => s + x, 0) / finals.length;
      expect(finals.every((x) => x > 0)).toBe(true);
      return Math.sqrt(finals.reduce((s, x) => s + (x - mean) ** 2, 0) / finals.length);
    };
    expect(spread(1)).toBeLessThan(0.1);
    expect(spread(12)).toBeGreaterThan(spread(1));
  });
});
