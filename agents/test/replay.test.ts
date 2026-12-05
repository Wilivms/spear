import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ISSUER_MARKUP, buildReplayData, fairValues, gains, replay, type ReplayData } from "../src/replay.js";
import { PROFILES } from "../src/profiles.js";

const ROOT = resolve(__dirname, "../..");
const data: ReplayData = JSON.parse(readFileSync(resolve(ROOT, "web/src/lib/demo/run5.json"), "utf8"));
const events = readFileSync(resolve(ROOT, "agents/logs", `${data.runId}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const fair = fairValues(data);
const byKey = (result: ReturnType<typeof replay>, key: string) => result.decisions.find((d) => d.key === key)!;

afterEach(() => vi.useRealTimers());

describe("run 5 replay data", () => {
  it("is exactly what the export builds from the run log", () => {
    const tickSpacing = Object.fromEntries(data.notes.map((n) => [n.key, n.tickSpacing]));
    const floorQ96 = Object.fromEntries(data.notes.map((n) => [n.key, n.floorQ96]));
    const alpha = PROFILES[0];
    expect(buildReplayData(events, { tickSpacing, floorQ96 }, { ...alpha.market, marginBps: alpha.marginBps, seed: alpha.seed })).toEqual(data);
  });

  it("carries the real clearing prices, fixings and payoffs", () => {
    expect(data.notes.map((n) => n.clearingUsdc.toFixed(2))).toEqual(["100.86", "98.56", "102.86"]);
    expect(data.fixings.map((f) => f.percent)).toEqual([132, 55, 80]);
    expect(data.notes.map((n) => n.settle.paid)).toEqual([100, 105, 88]);
    expect(data.notes.map((n) => n.floorQ96)).toEqual(data.notes.map(() => data.notes[0].floorQ96));
  });

  it("the browser pricer gives back alpha's fair values from run 5", () => {
    for (const n of data.notes) expect(fair[n.key].fairValue).toBe(n.agents.alpha.fairValue);
  });
});

describe("replay with a visitor's mandate", () => {
  it("a risk class 1 mandate abstains on FIN and KIRC", () => {
    const result = replay(data, { budgetUsdc: 900, maxRiskClass: 1, marginBps: 150 }, fair);
    expect(byKey(result, "fin").plan).toEqual({ action: "abstain", reason: "risk class 2 above mandate 1" });
    expect(byKey(result, "kirc").plan).toEqual({ action: "abstain", reason: "risk class 3 above mandate 1" });
    expect(byKey(result, "cpn").plan.action).toBe("bid");
    expect(result.paid).toBe(300);
  });

  it("a 500 bps margin leaves at least one order unfilled", () => {
    const result = replay(data, { budgetUsdc: 900, maxRiskClass: 3, marginBps: 500 }, fair);
    const unfilled = result.decisions.filter((d) => d.plan.action === "bid" && !d.filled);
    expect(unfilled.length).toBeGreaterThan(0);
    for (const d of unfilled) expect(d.limit).toBeLessThan(d.clearing);
  });

  it("P&L matches a hand computation", () => {
    const result = replay(data, { budgetUsdc: 300, maxRiskClass: 3, marginBps: 0 }, fair);
    expect(result.perNoteBudget).toBe(100);
    const cpn = byKey(result, "cpn");
    expect(cpn.filled).toBe(true);
    expect(cpn.notes).toBeCloseTo(100 / 100.86, 6);
    expect(cpn.recovered).toBeCloseTo((100 / 100.86) * 100, 6);
    const fin = byKey(result, "fin");
    expect(fin.recovered).toBeCloseTo((100 / 98.56) * 105, 6);
    const kirc = byKey(result, "kirc");
    expect(kirc.recovered).toBeCloseTo((100 / 102.86) * 88, 6);
    const expected = (100 / 100.86) * 100 + (100 / 98.56) * 105 + (100 / 102.86) * 88 - 300;
    expect(result.pnl).toBeCloseTo(expected, 6);
    expect(cpn.issuerCost).toBeCloseTo(cpn.notes * fair.cpn.fairValue * (1 + ISSUER_MARKUP), 6);
  });

  it("clamps the budget to 100..2000 USDC", () => {
    expect(replay(data, { budgetUsdc: 50_000, maxRiskClass: 3, marginBps: 0 }, fair).perNoteBudget).toBe(666);
    expect(replay(data, { budgetUsdc: 10, maxRiskClass: 3, marginBps: 0 }, fair).perNoteBudget).toBe(33);
  });

  it("time travel: the replay gives the same answer from today to +30 days", () => {
    const mandate = { budgetUsdc: 1_200, maxRiskClass: 2, marginBps: 200 };
    const today = Date.parse("2026-12-05T12:00:00Z");
    vi.useFakeTimers();
    vi.setSystemTime(today);
    const reference = JSON.stringify(replay(data, mandate, fairValues(data)), (_, v) => (typeof v === "bigint" ? v.toString() : v));
    for (let day = 1; day <= 30; day++) {
      vi.setSystemTime(today + day * 86_400_000);
      expect(JSON.stringify(replay(data, mandate, fairValues(data)), (_, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(reference);
    }
  });
});

describe("who gains", () => {
  it("clearing sits below every agent's fair value and far below the issuer price", () => {
    for (const row of gains(data)) {
      expect(row.clearing).toBeLessThan(Math.min(...Object.values(row.fairValues)));
      expect(row.issuerPrice).toBeCloseTo(row.meanFairValue * 1.08, 10);
      expect(row.savingPerNote).toBeGreaterThan(0);
    }
  });
});

describe("README table", async () => {
  const { gainsTable } = await import("../../scripts/who-gains.js");
  it("prints the run 5 numbers quoted in the README", () => {
    const table = gainsTable(gains(data));
    const readme = readFileSync(resolve(ROOT, "README.md"), "utf8");
    expect(readme).toContain(table);
  });
});
