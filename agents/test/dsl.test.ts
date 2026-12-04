import { describe, expect, it } from "vitest";
import { canonical, payoffExact, payoffFloat, riskClassOf } from "../src/dsl.js";
import { CPN, FIN, KIRC } from "./fixtures.js";

const I = 5_000n * 10n ** 8n;
const pct = (p: number) => (I * BigInt(Math.round(p * 100))) / 10_000n;
const usdc = (v: number) => BigInt(Math.round(v * 1e6));

describe("payoffExact", () => {
  it("capital-protected note pays 100 plus 70% of the rise", () => {
    expect(payoffExact(CPN, I, [pct(80)])).toBe(usdc(100));
    expect(payoffExact(CPN, I, [pct(120)])).toBe(usdc(114));
  });

  it("reverse convertible knocks in at exactly the barrier, including the final fixing", () => {
    expect(payoffExact(KIRC, I, [pct(100), pct(60), pct(90)])).toBe(usdc(98));
    expect(payoffExact(KIRC, I, [pct(100), pct(60.01), pct(90)])).toBe(usdc(108));
    expect(payoffExact(KIRC, I, [pct(100), pct(100), pct(55)])).toBe(usdc(63));
    expect(payoffExact(KIRC, I, [pct(50), pct(70), pct(100)])).toBe(usdc(108));
  });

  it("shark fin knocks out at exactly 130% and pays the rebate", () => {
    expect(payoffExact(FIN, I, [pct(100), pct(129.99), pct(129.99)])).toBe(usdc(129.99));
    expect(payoffExact(FIN, I, [pct(100), pct(130), pct(90)])).toBe(usdc(105));
    expect(payoffExact(FIN, I, [pct(100), pct(100), pct(80)])).toBe(usdc(100));
  });

  it("float evaluation agrees with the exact one", () => {
    for (const [dsl, path] of [
      [KIRC, [1, 0.6, 0.9]],
      [FIN, [1, 1.2, 1.25]],
      [CPN, [1.1]],
    ] as const) {
      const exact = Number(payoffExact(dsl, I, path.map((p) => pct(p * 100)))) / 1e6;
      expect(payoffFloat(dsl, [...path])).toBeCloseTo(exact, 6);
    }
  });
});

describe("canonical and risk class", () => {
  it("is independent of key order", () => {
    const { knockOut, ...rest } = FIN;
    const reordered = { knockOut, ...rest };
    expect(canonical(reordered)).toBe(canonical(FIN));
    expect(canonical(FIN)).not.toBe(canonical(KIRC));
  });

  it("matches the risk classes of the term sheets", () => {
    expect([riskClassOf(CPN), riskClassOf(FIN), riskClassOf(KIRC)]).toEqual([1, 2, 3]);
  });
});
