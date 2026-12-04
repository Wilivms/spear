import type { Role } from "../../scripts/lib/env.js";
import type { MarketAssumptions } from "./pricer.js";

export type AgentProfile = {
  name: "alpha" | "beta" | "rogue";
  role: Role;
  label: string;
  market: MarketAssumptions;
  marginBps: number;
  budgetUsdc: number;
  respectsMandate: boolean;
  seed: number;
};

export const PROFILES: AgentProfile[] = [
  { name: "alpha", role: "AGENT_ALPHA", label: "alpha-spear", market: { vol: 0.18, rate: 0.04 }, marginBps: 150, budgetUsdc: 20_000, respectsMandate: true, seed: 101 },
  { name: "beta", role: "AGENT_BETA", label: "beta-spear", market: { vol: 0.24, rate: 0.04 }, marginBps: 300, budgetUsdc: 8_000, respectsMandate: true, seed: 202 },
  { name: "rogue", role: "AGENT_ROGUE", label: "rogue-spear", market: { vol: 0.12, rate: 0.04 }, marginBps: 0, budgetUsdc: 5_000, respectsMandate: false, seed: 303 },
];
