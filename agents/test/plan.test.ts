import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as plan from "../src/plan.js";
import * as bid from "../src/bid.js";

const TICK = (10_000n << 96n) / 10n ** 18n;
const auction = { clearingPrice: 9_000n * TICK, floorPrice: 9_000n * TICK, tickSpacing: TICK, startBlock: 10n, endBlock: 20n, block: 10n };
const mandate = { maxNotional: 1_000_000_000n, maxRiskClass: 2, expiry: 2_000n };
const profile = { marginBps: 150, budgetUsdc: 400, respectsMandate: true };

describe("plan module", () => {
  it("has no node, viem or Bloxchain import", () => {
    const source = readFileSync(resolve(__dirname, "../src/plan.ts"), "utf8");
    expect(source).not.toMatch(/^import /m);
  });

  it("is the code the onchain agent runs", () => {
    expect(bid.planBid).toBe(plan.planBid);
    expect(bid.usdcPriceToQ96).toBe(plan.usdcPriceToQ96);
    expect(bid.q96ToUsdc).toBe(plan.q96ToUsdc);
  });

  it("limit price is fair value minus the margin", () => {
    expect(plan.limitPrice(100, 150)).toBeCloseTo(98.5, 10);
    expect(plan.limitPrice(100, 0)).toBe(100);
  });

  it("sizes the bid to the per-note budget, then to what is left of the mandate", () => {
    const first = plan.planBid({ profile, product: { riskClass: 1 }, fairValue: 102, mandate, usedNotional: 0n, nowSeconds: 1_000, auction });
    expect(first).toMatchObject({ action: "bid", amount: 400_000_000n });
    if (first.action === "bid") expect(first.maxPriceUsdc).toBeCloseTo(100.47, 6);
    const last = plan.planBid({ profile, product: { riskClass: 1 }, fairValue: 102, mandate, usedNotional: 800_000_000n, nowSeconds: 1_000, auction });
    expect(last).toMatchObject({ action: "bid", amount: 200_000_000n });
  });

  it("abstains above the risk class, after expiry and when the limit is under the floor", () => {
    expect(plan.planBid({ profile, product: { riskClass: 3 }, fairValue: 102, mandate, usedNotional: 0n, nowSeconds: 1_000, auction })).toEqual({ action: "abstain", reason: "risk class 3 above mandate 2" });
    expect(plan.planBid({ profile, product: { riskClass: 1 }, fairValue: 102, mandate, usedNotional: 0n, nowSeconds: 2_001, auction })).toEqual({ action: "abstain", reason: "mandate expired" });
    expect(plan.planBid({ profile, product: { riskClass: 1 }, fairValue: 91, mandate, usedNotional: 0n, nowSeconds: 1_000, auction }).action).toBe("abstain");
  });
});
