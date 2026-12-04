import { describe, expect, it } from "vitest";
import { DEMO_PATH_BPS, scriptedPath, simulatePath } from "./fixings.js";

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

describe("scriptedPath", () => {
  it("knocks out the shark fin, then knocks in the reverse convertible and ends below strike", () => {
    const dates = [strike + 3600, strike + 4200, strike + 4800, strike + 4800];
    const path = scriptedPath(initial, dates);
    const levels = Object.values(path).map((level) => Number(BigInt(level) * 10_000n / initial));
    expect(levels).toEqual(DEMO_PATH_BPS);
    expect(levels[0]).toBeGreaterThanOrEqual(13_000);
    expect(Math.min(...levels)).toBeLessThanOrEqual(6_000);
    expect(levels.at(-1)!).toBeLessThan(10_000);
  });

  it("refuses a schedule with a different number of observations", () => {
    expect(() => scriptedPath(initial, [strike + 1, strike + 2])).toThrow();
  });
});
