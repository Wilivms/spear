import { encodeAbiParameters, getAddress, parseAbiParameters, type Address } from "viem";
import { txUrl } from "../../scripts/lib/env.js";
import { STATUS_KEY, agentName, dnsEncode } from "../../scripts/lib/ens.js";
import { governed } from "./bid.js";
import type { AgentProfile } from "./profiles.js";

export const PRODUCT_NAME: Record<string, string> = {
  cpn: "Capital-Protected Note",
  fin: "Shark-Fin Note",
  kirc: "Knock-In Reverse Convertible",
};

export const productName = (key: string) => PRODUCT_NAME[key] ?? key;

export function statusText(key: string, outcome: { action: "bid"; amountUsdc: number; maxPriceUsdc: number; accepted: boolean; reason?: string } | { action: "abstain"; reason: string }) {
  const name = productName(key);
  if (outcome.action === "abstain") return `abstained on ${name}: ${outcome.reason}`;
  const bid = `bid ${outcome.amountUsdc} USDC at max ${outcome.maxPriceUsdc.toFixed(2)} on ${name}`;
  return outcome.accepted ? `${bid}, accepted` : `${bid}, rejected: ${outcome.reason}`;
}

export async function publishStatus(profile: AgentProfile, account: Address, resolver: Address, text: string) {
  const params = encodeAbiParameters(parseAbiParameters("bytes, string, string"), [dnsEncode(agentName(profile.label)), STATUS_KEY, text]);
  const hash = await governed(profile, account, "ensStatus", getAddress(resolver), params);
  return txUrl(hash);
}
