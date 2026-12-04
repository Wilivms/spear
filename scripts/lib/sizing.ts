import { PROFILES, type AgentProfile } from "../../agents/src/profiles.js";

export const PRODUCT_RISK_CLASS: Record<string, number> = { cpn: 1, fin: 2, kirc: 3 };
export const PAR_USDC = 100;
export const TARGET_COVERAGE = 1.5;
export const POOL_NOTES = 40;

export type MandateView = { maxNotional: bigint | string; maxRiskClass: number };

export function expectedDemandUsdc(riskClass: number, mandates: Record<string, MandateView>, profiles: AgentProfile[] = PROFILES): number {
  return profiles
    .filter((p) => p.respectsMandate)
    .map((p) => {
      const mandate = mandates[p.name];
      if (!mandate || riskClass > mandate.maxRiskClass) return 0;
      return Math.min(p.budgetUsdc, Number(BigInt(mandate.maxNotional) / 1_000_000n));
    })
    .reduce((sum, x) => sum + x, 0);
}

export function auctionNotes(demandUsdc: number, coverage = TARGET_COVERAGE): number {
  return Math.max(10, Math.floor(demandUsdc / (PAR_USDC * coverage)));
}

export function sizeAuctions(mandates: Record<string, MandateView>) {
  return Object.fromEntries(
    Object.entries(PRODUCT_RISK_CLASS).map(([key, riskClass]) => {
      const demand = expectedDemandUsdc(riskClass, mandates);
      return [key, { demandUsdc: demand, auctionNotes: auctionNotes(demand), poolNotes: POOL_NOTES }];
    }),
  );
}
