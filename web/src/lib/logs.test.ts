import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LOG_CHUNK, ranges } from "./logs";
import { feedOutcome } from "./outcome";
import { feedSwaps } from "./secondary";
import type { Feed } from "./feed";

const feed: Feed = JSON.parse(readFileSync(resolve(__dirname, "../../public/data/feed.json"), "utf8"));

describe("log ranges", () => {
  it("covers the span in contiguous chunks of at most 45k blocks", () => {
    const parts = ranges(12_200_000n, 12_330_001n);
    expect(parts[0][0]).toBe(12_200_000n);
    expect(parts.at(-1)![1]).toBe(12_330_001n);
    for (const [from, to] of parts) expect(to - from + 1n <= LOG_CHUNK).toBe(true);
    for (let i = 1; i < parts.length; i++) expect(parts[i][0]).toBe(parts[i - 1][1] + 1n);
  });
  it("returns one range when the span is short", () => {
    expect(ranges(100n, 100n)).toEqual([[100n, 100n]]);
  });
});

describe("fallback on feed.json when Sepolia logs are unreachable", () => {
  it("rebuilds run 5: fixings, knock-out, knock-in, settlements and redemptions", () => {
    const fin = feedOutcome(feed, "fin");
    expect(fin.source).toBe("feed");
    expect(fin.fixings.map((f) => f.ratio)).toEqual([1.32, 0.55, 0.8]);
    expect(fin.event).toMatchObject({ label: "knocked out", index: 0 });
    expect(fin.paid).toBe(105);
    const kirc = feedOutcome(feed, "kirc");
    expect(kirc.event).toMatchObject({ label: "knocked in", index: 1 });
    expect(kirc.paid).toBe(88);
    const cpn = feedOutcome(feed, "cpn");
    expect(cpn.final).toBe(0.8);
    expect(cpn.paid).toBe(100);
    expect(cpn.redemptions.map((r) => r.ens)).toEqual(["alpha.spear.eth", "beta.spear.eth"]);
    expect(cpn.redemptions[0].usdc).toBeCloseTo(9938.9, 1);
    expect(cpn.redemptions.every((r) => /^0x[0-9a-f]{64}$/.test(r.tx))).toBe(true);
  });
  it("rebuilds alpha's pool buys from the market run log", () => {
    const accounts = Object.fromEntries(Object.entries(feed.agents).map(([name, a]) => [name, a.account]));
    const swaps = feedSwaps(feed.market!.secondary!, feed.market!.events, accounts);
    expect(swaps.map((s) => [s.key, s.notes, s.usdc])).toEqual([
      ["fin", 0.34, 33.71],
      ["cpn", 0.31, 30.61],
    ]);
    expect(swaps.every((s) => s.buyer === feed.agents.alpha.account && /^0x[0-9a-f]{64}$/.test(s.tx))).toBe(true);
  });
});
