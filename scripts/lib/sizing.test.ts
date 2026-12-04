import { describe, expect, it } from "vitest";
import { auctionNotes, expectedDemandUsdc, sizeAuctions } from "./sizing.js";

const mandates = {
  alpha: { maxNotional: "50000000000", maxRiskClass: 3 },
  beta: { maxNotional: "20000000000", maxRiskClass: 2 },
  rogue: { maxNotional: "1000000000", maxRiskClass: 1 },
};

describe("auction sizing", () => {
  it("counts only agents whose mandate allows the product, capped by budget and mandate", () => {
    expect(expectedDemandUsdc(1, mandates)).toBe(28_000);
    expect(expectedDemandUsdc(3, mandates)).toBe(20_000);
  });

  it("ignores the rogue agent, whose bids the hook rejects", () => {
    expect(expectedDemandUsdc(1, { ...mandates, rogue: { maxNotional: "999000000000", maxRiskClass: 3 } })).toBe(28_000);
  });

  it("sizes supply so that demand at par covers it about 2.5 times", () => {
    const sizes = sizeAuctions(mandates);
    for (const s of Object.values(sizes)) expect((s.demandUsdc / (s.auctionNotes * 100))).toBeGreaterThanOrEqual(2.5);
    expect(sizes.cpn.auctionNotes).toBe(112);
    expect(sizes.kirc.auctionNotes).toBe(80);
    expect(auctionNotes(0)).toBe(10);
  });
});
