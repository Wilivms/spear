import { describe, expect, it } from "vitest";
import { MIN_MARGIN_BLOCKS, preparationMargin } from "../src/margin.js";

describe("preparation margin", () => {
  it("passes with at least the minimum margin", () => {
    expect(preparationMargin(1_120, 1_110).ok).toBe(true);
    expect(preparationMargin(1_120, 1_000).blocksLeft).toBe(120);
  });

  it("stops one block short of the minimum", () => {
    const margin = preparationMargin(1_120, 1_111);
    expect(margin.ok).toBe(false);
    expect(margin.blocksLeft).toBe(9);
    expect(margin.reason).toContain("preparation late: only 9 block(s) left");
  });

  it("stops when the auctions are already open", () => {
    const margin = preparationMargin(1_120, 1_125);
    expect(margin.ok).toBe(false);
    expect(margin.reason).toContain("opened at block 1120, 5 block(s) ago");
  });

  it("defaults to 10 blocks", () => {
    expect(MIN_MARGIN_BLOCKS).toBe(10);
    expect(preparationMargin(100, 90).ok).toBe(true);
    expect(preparationMargin(100, 91).ok).toBe(false);
  });
});
