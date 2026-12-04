import { describe, expect, it } from "vitest";
import { planBid, q96ToUsdc, usdcPriceToQ96 } from "../src/bid.js";
import { PROFILES } from "../src/profiles.js";

const TICK = (1_000_000n << 96n) / 10n ** 18n;
const [alpha, beta, rogue] = PROFILES;
const start = 1_800_000_000;
const auction = { clearingPrice: 90n * TICK, floorPrice: 90n * TICK, tickSpacing: TICK, startBlock: 100n, endBlock: 200n, block: 150n };
const mandate = { maxNotional: 50_000_000_000n, maxRiskClass: 3, expiry: BigInt(start + 30 * 86_400) };
const product = { key: "kirc", auction: "0x0000000000000000000000000000000000000001", hook: "0x0000000000000000000000000000000000000002", riskClass: 3 } as const;
const base = { profile: alpha, product, fairValue: 107.4, mandate, usedNotional: 0n, nowSeconds: start, auction };

describe("price conversion", () => {
  it("rounds down to the tick", () => {
    expect(usdcPriceToQ96(105.9, TICK)).toBe(105n * TICK);
    expect(q96ToUsdc(105n * TICK)).toBeCloseTo(105, 6);
  });

  it("keeps cents with the 0.01 USDC tick used by the auctions", () => {
    const CENT = (10_000n << 96n) / 10n ** 18n;
    expect(usdcPriceToQ96(100.917, CENT)).toBe(10_091n * CENT);
    expect(q96ToUsdc(10_091n * CENT)).toBeCloseTo(100.91, 6);
    expect(usdcPriceToQ96(100.917, CENT)).toBeGreaterThan(usdcPriceToQ96(100.899, CENT));
  });
});

describe("planBid", () => {
  it("bids fair value minus margin within the budget", () => {
    const plan = planBid(base);
    expect(plan.action).toBe("bid");
    if (plan.action === "bid") {
      expect(plan.maxPriceUsdc).toBeCloseTo(105, 6);
      expect(plan.amount).toBe(10_000_000_000n);
    }
  });

  it("sizes down to the remaining mandate", () => {
    const plan = planBid({ ...base, usedNotional: 45_000_000_000n });
    expect(plan.action === "bid" && plan.amount).toBe(5_000_000_000n);
    expect(planBid({ ...base, usedNotional: 50_000_000_000n }).action).toBe("abstain");
  });

  it("respects the risk class unless the agent is rogue", () => {
    const strict = { ...mandate, maxRiskClass: 2 };
    expect(planBid({ ...base, profile: beta, mandate: strict })).toMatchObject({ action: "abstain" });
    expect(planBid({ ...base, profile: rogue, mandate: { ...mandate, maxRiskClass: 1, maxNotional: 1n } })).toMatchObject({ action: "bid", ignoresMandate: true });
  });

  it("abstains when the price does not clear", () => {
    expect(planBid({ ...base, fairValue: 91 }).action).toBe("abstain");
    expect(planBid({ ...base, auction: { ...auction, clearingPrice: 106n * TICK } }).action).toBe("abstain");
  });

  it("time travel: the mandate expires and the auction ends within 30 days", () => {
    for (let day = 0; day <= 31; day++) {
      const plan = planBid({ ...base, nowSeconds: start + day * 86_400 });
      expect(plan.action).toBe(day <= 30 ? "bid" : "abstain");
    }
    expect(planBid({ ...base, auction: { ...auction, block: 200n } })).toMatchObject({ action: "abstain", reason: "auction is over" });
    expect(planBid({ ...base, auction: { ...auction, block: 99n } }).action).toBe("abstain");
  });
});
