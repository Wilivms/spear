import { describe, expect, it } from "vitest";
import { PROFILES } from "../src/profiles.js";
import { askWithFee, costOf, marginalAfter, notesUpTo, planSecondary, reservesFrom } from "../src/secondary.js";

const alpha = PROFILES[0];
const cpnPool = { notes: 40, usdc: 3907.6 };
const kircPool = { notes: 40, usdc: 4252.8 };
const mandate = { maxNotional: 50_000_000_000n, maxRiskClass: 3, expiry: 1_799_030_448n };
const now = 1_796_450_000;
const base = { profile: alpha, mandate, usedNotionalUsdc: 30_000, budgetUsdc: 70, nowSeconds: now };

describe("secondary market", () => {
  it("reads full-range reserves from slot0 and liquidity", () => {
    const price = (3907.6e6 / 40e18) * 2 ** 192;
    const sqrt = BigInt(Math.round(Math.sqrt(price)));
    const liquidity = BigInt(Math.round(Math.sqrt(40e18 * 3907.6e6)));
    const r = reservesFrom(sqrt, liquidity, true);
    expect(r.notes).toBeCloseTo(40, 6);
    expect(r.usdc).toBeCloseTo(3907.6, 3);
    const flipped = reservesFrom(BigInt(Math.round(2 ** 96 / Math.sqrt(3907.6e6 / 40e18))), liquidity, false);
    expect(flipped.notes).toBeCloseTo(40, 6);
  });

  it("buys until the marginal price reaches the limit, never past it", () => {
    const limit = 99.58;
    const notes = notesUpTo(cpnPool, limit);
    expect(notes).toBeGreaterThan(0.3);
    expect(notes).toBeLessThan(0.33);
    expect(marginalAfter(cpnPool, notes)).toBeLessThanOrEqual(limit);
    expect(marginalAfter(cpnPool, notes + 0.01)).toBeGreaterThan(limit);
    expect(costOf(cpnPool, notes) / notes).toBeLessThan(marginalAfter(cpnPool, notes));
  });

  it("plans the CPN buy with a cap on the USDC paid", () => {
    const plan = planSecondary({ ...base, productName: "CPN", riskClass: 1, fairValue: 101.099, pool: cpnPool });
    expect(plan.action).toBe("buy");
    if (plan.action !== "buy") return;
    expect(plan.notes).toBeCloseTo(0.32, 2);
    expect(plan.maxUsdcIn).toBeGreaterThanOrEqual(plan.cost);
    expect(plan.maxUsdcIn).toBeLessThanOrEqual(plan.notes * plan.limit);
    expect(plan.reason).toContain("I stop there");
  });

  it("skips KIRC when the pool asks more than fair value minus margin", () => {
    const plan = planSecondary({ ...base, productName: "KIRC", riskClass: 3, fairValue: 107.949, pool: kircPool });
    expect(plan.action).toBe("skip");
    expect(askWithFee(kircPool)).toBeGreaterThan(107.949 * 0.985);
    expect(plan.reason).toContain("above my limit");
  });

  it("stops once the pool is at the limit", () => {
    const limit = 99.58;
    const notes = notesUpTo(cpnPool, limit);
    const cost = costOf(cpnPool, notes);
    const after = { notes: cpnPool.notes - notes, usdc: cpnPool.usdc + cost * 0.997 };
    const plan = planSecondary({ ...base, productName: "CPN", riskClass: 1, fairValue: limit / 0.985, pool: after });
    expect(plan.action).toBe("skip");
    if (plan.action === "skip") expect(plan.short).toContain("at limit");
  });

  it("checks the mandate before anything else", () => {
    const args = { ...base, productName: "CPN", riskClass: 1, fairValue: 101.099, pool: cpnPool };
    expect(planSecondary({ ...args, mandate: undefined }).reason).toBe("no mandate in ENS");
    expect(planSecondary({ ...args, nowSeconds: Number(mandate.expiry) + 1 }).reason).toBe("mandate expired");
    expect(planSecondary({ ...args, riskClass: 4 }).reason).toContain("risk class 4 above mandate 3");
    expect(planSecondary({ ...args, usedNotionalUsdc: 50_000 }).action).toBe("skip");
    const tight = planSecondary({ ...args, usedNotionalUsdc: 50_000 - 15 });
    expect(tight.action).toBe("buy");
    if (tight.action === "buy") expect(tight.cost).toBeLessThanOrEqual(15);
  });

  it("stays valid from today to +30 days on the mandate clock", () => {
    const args = { ...base, productName: "CPN", riskClass: 1, fairValue: 101.099, pool: cpnPool };
    for (let day = 0; day <= 30; day++) {
      const t = now + day * 86_400;
      const plan = planSecondary({ ...args, nowSeconds: t });
      expect(plan.action).toBe(BigInt(t) > mandate.expiry ? "skip" : "buy");
    }
  });
});
