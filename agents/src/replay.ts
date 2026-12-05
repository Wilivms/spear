import type { PayoffDsl } from "./dsl.js";
import { YEAR_SECONDS, observationTimes, price, type MarketAssumptions } from "./pricer.js";
import { limitPrice, planBid, q96ToUsdc, type BidPlan } from "./plan.js";

export const ISSUER_MARKUP = 0.08;
export const ISSUER_SOURCE = {
  cite: "Henderson & Pearson (2011), Journal of Financial Economics 100(2)",
  claim: "offering prices of 64 issues were on average almost 8% above fair value",
  url: "https://doi.org/10.1016/j.jfineco.2010.12.006",
};
export const BUDGET_RANGE = { min: 100, max: 2_000 };
export const ETHERSCAN = "https://sepolia.etherscan.io";

export type AgentQuote = { fairValue: number; stdError: number; maxPriceUsdc?: number; abstained?: string; bidTx?: string; accepted?: boolean };

export type ReplayNote = {
  key: string;
  name: string;
  riskClass: number;
  dsl: PayoffDsl;
  observationDates: number[];
  pricedAt: number;
  spotRelative: number;
  auction: string;
  note: string;
  auctionStartBlock: number;
  auctionEndBlock: number;
  floorQ96: string;
  tickSpacing: string;
  clearingQ96: string;
  clearingUsdc: number;
  agents: Record<string, AgentQuote>;
  settle: { paid: number; tx: string };
};

export type ReplayData = {
  runId: string;
  timeScale: number;
  market: MarketAssumptions;
  marginBps: number;
  seed: number;
  paths: number;
  fixings: { date: number; level: number; percent: number; tx: string }[];
  notes: ReplayNote[];
};

export type DemoMandate = { budgetUsdc: number; maxRiskClass: number; marginBps: number };

export type NoteDecision = {
  key: string;
  name: string;
  riskClass: number;
  fairValue: number;
  limit: number;
  clearing: number;
  plan: BidPlan;
  filled: boolean;
  paid: number;
  notes: number;
  recovered: number;
  pnl: number;
  issuerPrice: number;
  issuerCost: number;
  issuerPnl: number;
};

export type ReplayResult = { perNoteBudget: number; decisions: NoteDecision[]; paid: number; recovered: number; pnl: number; issuerCost: number; issuerPnl: number };

const NAMES: Record<string, string> = { cpn: "Capital-Protected Note", fin: "Shark-Fin Note", kirc: "Knock-In Reverse Convertible" };
const ORDER = ["cpn", "fin", "kirc"];
const txHash = (url?: string) => url?.split("/tx/")[1];

export function pricingTime(observationDates: number[], maturityYears: number, timeScale: number) {
  return Math.round(observationDates[observationDates.length - 1] - (maturityYears * YEAR_SECONDS) / timeScale);
}

export function buildReplayData(events: Record<string, any>[], chain: { tickSpacing: Record<string, string>; floorQ96: Record<string, string> }, market: MarketAssumptions & { marginBps: number; seed: number }): ReplayData {
  const need = (event: Record<string, any> | undefined, what: string) => {
    if (!event) throw new Error(`run log has no ${what}`);
    return event;
  };
  const deploy = need(events.find((e) => e.step === "deploy"), "deploy");
  const start = need(events.find((e) => e.step === "start"), "start");
  const timeScale = Number(/time scale (\d+)x/.exec(deploy.reason)?.[1]);
  const find = (step: string, product: string, agent?: string) => need(events.find((e) => e.step === step && e.product === product && (agent === undefined || e.agent === agent)), `${step} ${product} ${agent ?? ""}`);
  const notes = ORDER.map((key): ReplayNote => {
    const p = deploy.products[key];
    const dsl = find("translate", key).dsl;
    if (!dsl || !find("verify", key).ok) throw new Error(`no verified payoff for ${key}`);
    const closed = find("auction-closed", key);
    const settle = find("settle", key);
    const alpha = find("price", key, "alpha");
    const agents = Object.fromEntries(
      ["alpha", "beta", "rogue"].map((agent) => {
        const priced = find("price", key, agent);
        const plan = find("plan", key, agent).plan;
        const bid = events.find((e) => e.step === "bid" && e.product === key && e.agent === agent);
        return [agent, { fairValue: priced.valuation.fairValue, stdError: priced.valuation.stdError, maxPriceUsdc: plan?.action === "bid" ? plan.maxPriceUsdc : undefined, abstained: plan?.action === "abstain" ? plan.reason : undefined, bidTx: txHash(bid?.tx), accepted: bid?.accepted }];
      }),
    );
    return {
      key,
      name: NAMES[key],
      riskClass: Number(p.riskClass),
      dsl,
      observationDates: p.observationDates.map(Number),
      pricedAt: pricingTime(p.observationDates.map(Number), alpha.valuation.maturityYears, timeScale),
      spotRelative: 1,
      auction: p.auction,
      note: p.note,
      auctionStartBlock: Number(p.auctionStartBlock),
      auctionEndBlock: Number(p.auctionEndBlock),
      floorQ96: chain.floorQ96[key],
      tickSpacing: chain.tickSpacing[key],
      clearingQ96: closed.clearingPrice,
      clearingUsdc: q96ToUsdc(BigInt(closed.clearingPrice)),
      agents,
      settle: { paid: Number(settle.paid) / 1e6, tx: txHash(settle.tx)! },
    };
  });
  const fixings = events
    .filter((e) => e.step === "fixing")
    .map((e) => ({ date: Number(e.date), level: Number(e.level) / 1e8, percent: Number(/\(([\d.]+)% of initial\)/.exec(e.reason)?.[1]), tx: txHash(e.tx)! }));
  return { runId: start.runId, timeScale, market: { vol: market.vol, rate: market.rate }, marginBps: market.marginBps, seed: market.seed, paths: 20_000, fixings, notes };
}

export function fairValues(data: ReplayData): Record<string, { fairValue: number; stdError: number }> {
  return Object.fromEntries(
    data.notes.map((n) => {
      const result = price({ dsl: n.dsl, spotRelative: n.spotRelative, observationTimes: observationTimes(n.observationDates, n.pricedAt, data.timeScale), market: data.market, seed: data.seed, paths: data.paths });
      return [n.key, { fairValue: result.fairValue, stdError: result.stdError }];
    }),
  );
}

export function replay(data: ReplayData, mandate: DemoMandate, fair: Record<string, { fairValue: number }>): ReplayResult {
  const budget = Math.min(Math.max(mandate.budgetUsdc, BUDGET_RANGE.min), BUDGET_RANGE.max);
  const perNoteBudget = Math.floor(budget / data.notes.length);
  let used = 0n;
  const decisions = data.notes.map((n): NoteDecision => {
    const fairValue = fair[n.key].fairValue;
    const floor = BigInt(n.floorQ96);
    const plan = planBid({
      profile: { marginBps: mandate.marginBps, budgetUsdc: perNoteBudget, respectsMandate: true },
      product: { riskClass: n.riskClass },
      fairValue,
      mandate: { maxNotional: BigInt(budget) * 1_000_000n, maxRiskClass: mandate.maxRiskClass, expiry: BigInt(n.pricedAt + 86_400) },
      usedNotional: used,
      nowSeconds: n.pricedAt,
      auction: { clearingPrice: floor, floorPrice: floor, tickSpacing: BigInt(n.tickSpacing), startBlock: BigInt(n.auctionStartBlock), endBlock: BigInt(n.auctionEndBlock), block: BigInt(n.auctionStartBlock) },
    });
    const issuerPrice = fairValue * (1 + ISSUER_MARKUP);
    const filled = plan.action === "bid" && plan.maxPriceQ96 >= BigInt(n.clearingQ96);
    if (plan.action === "bid") used += plan.amount;
    const paid = filled ? Number(plan.amount) / 1e6 : 0;
    const notes = filled ? paid / n.clearingUsdc : 0;
    const recovered = notes * n.settle.paid;
    const issuerCost = notes * issuerPrice;
    return { key: n.key, name: n.name, riskClass: n.riskClass, fairValue, limit: limitPrice(fairValue, mandate.marginBps), clearing: n.clearingUsdc, plan, filled, paid, notes, recovered, pnl: recovered - paid, issuerPrice, issuerCost, issuerPnl: recovered - issuerCost };
  });
  const sum = (f: (d: NoteDecision) => number) => decisions.reduce((a, d) => a + f(d), 0);
  return { perNoteBudget, decisions, paid: sum((d) => d.paid), recovered: sum((d) => d.recovered), pnl: sum((d) => d.pnl), issuerCost: sum((d) => d.issuerCost), issuerPnl: sum((d) => d.issuerPnl) };
}

export type GainsRow = { key: string; name: string; fairValues: Record<string, number>; meanFairValue: number; clearing: number; issuerPrice: number; savingPerNote: number; savingPercent: number; belowFairPercent: number };

export function gains(data: ReplayData): GainsRow[] {
  return data.notes.map((n) => {
    const values = Object.fromEntries(Object.entries(n.agents).map(([agent, q]) => [agent, q.fairValue]));
    const list = Object.values(values);
    const meanFairValue = list.reduce((a, b) => a + b, 0) / list.length;
    const issuerPrice = meanFairValue * (1 + ISSUER_MARKUP);
    return {
      key: n.key,
      name: n.name,
      fairValues: values,
      meanFairValue,
      clearing: n.clearingUsdc,
      issuerPrice,
      savingPerNote: issuerPrice - n.clearingUsdc,
      savingPercent: (issuerPrice - n.clearingUsdc) / issuerPrice,
      belowFairPercent: (meanFairValue - n.clearingUsdc) / meanFairValue,
    };
  });
}

export const etherscanTx = (hash: string) => `${ETHERSCAN}/tx/${hash}`;
export const etherscanAddress = (address: string) => `${ETHERSCAN}/address/${address}`;
