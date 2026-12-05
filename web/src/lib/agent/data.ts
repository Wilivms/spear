import { getAddress, zeroAddress, type Address } from "viem";
import { productName, txHash, type Feed } from "../feed";
import { ERC8004_REGISTRY, bloxInfo, decodeAccounts, decodeErc7930List, decodeMandate, locate, readAddr, readData, readText, targets, validatedBids } from "../live";

export const SKILLS = [
  { id: "get_mandate", name: "Mandate", description: "The spear.mandate data record its principal wrote in ENS: notional cap per product, maximum risk class, expiry; and the agent-context text record, which lists what the agent key may sign.", tags: ["ens", "mandate"], examples: ["What is your mandate?"] },
  { id: "get_status", name: "Last status", description: "The agent-status text record, the only ENS record the agent may write, updated after each decision.", tags: ["ens", "status"], examples: ["What is your status?"] },
  { id: "get_past_bids", name: "Past bids", description: "Bids accepted by the validation hooks, read from their events, and every attempt from the run log, refusals included.", tags: ["uniswap-cca", "bids"], examples: ["Which bids did you place?"] },
  { id: "get_fair_value", name: "Fair value", description: "The fair value the agent's deterministic Monte Carlo engine computed for each product during run 5, the filmed run of Dec 5 (stress path, compressed maturities), with its assumptions. It does not cover the market series on Chainlink.", tags: ["pricing"], examples: ["What fair value did you compute for the shark fin?"] },
] as const;

export type SkillId = (typeof SKILLS)[number]["id"];

export async function loadFeedFrom(origin: string): Promise<Feed> {
  const response = await fetch(new URL("/data/feed.json", origin), { cache: "no-store" });
  if (!response.ok) throw new Error(`feed.json ${response.status}`);
  return response.json();
}

export function agentOf(feed: Feed, label: string) {
  const agent = feed.agents[label];
  if (!agent) throw new Error(`unknown agent "${label}", expected one of ${Object.keys(feed.agents).join(", ")}`);
  return agent;
}

async function where(name: string) {
  const found = await locate(name);
  if (!found) throw new Error(`${name} has no resolver in ENSv2`);
  return found;
}

export async function getMandate(feed: Feed, label: string) {
  const { ens } = agentOf(feed, label);
  const { resolver, owner } = await where(ens);
  const [account, raw, context] = await Promise.all([readAddr(resolver, ens), readData(resolver, ens, "spear.mandate"), readText(resolver, ens, "agent-context")]);
  const mandate = decodeMandate(raw);
  return {
    name: ens,
    principal: owner,
    governedAccount: account,
    record: "spear.mandate",
    resolver,
    mandate: mandate
      ? { maxNotionalUsdcPerProduct: mandate.maxNotionalUsdc, maxRiskClass: mandate.maxRiskClass, expiresAt: new Date(mandate.expiry * 1000).toISOString() }
      : null,
    agentContext: context || null,
  };
}

export async function getStatus(feed: Feed, label: string) {
  const { ens } = agentOf(feed, label);
  const { resolver } = await where(ens);
  return { name: ens, record: "agent-status", resolver, status: (await readText(resolver, ens, "agent-status")) || null };
}

export async function getPastBids(feed: Feed, label: string) {
  const agent = agentOf(feed, label);
  const account = getAddress(agent.account);
  const accepted = [];
  for (const t of targets(feed)) {
    const bids = await validatedBids(t.hook, "", t.startBlock, t.endBlock, account).catch(() => []);
    for (const b of bids) accepted.push({ product: t.key, name: t.name, amountUsdc: b.amount, block: Number(b.block), tx: b.tx });
  }
  const attempts = feed.events
    .filter((e) => e.agent === label && e.step === "bid" && e.sent !== false && txHash(e))
    .map((e) => ({ product: e.product, name: productName(e.product ?? ""), accepted: Boolean(e.ok), reason: e.reason, tx: txHash(e) }));
  return { name: agent.ens, account, run: feed.demo?.runId ?? null, acceptedByHooks: accepted, attemptsInRunLog: attempts };
}

export function getFairValue(feed: Feed, label: string, product?: string) {
  const agent = agentOf(feed, label);
  const keys = product ? [product] : Object.keys(feed.products);
  const values = keys.map((key) => {
    const priced = feed.events.filter((e) => e.agent === label && e.product === key && e.step === "price").at(-1);
    const plan = feed.events.filter((e) => e.agent === label && e.product === key && e.step === "plan").at(-1);
    const valuation = priced?.valuation as { fairValue: number; stdError: number; maturityYears: number } | undefined;
    return {
      product: key,
      name: productName(key),
      fairValueUsdcPerNote: valuation?.fairValue ?? null,
      standardError: valuation?.stdError ?? null,
      maturityYears: valuation?.maturityYears ?? null,
      assumptions: priced?.assumptions ?? null,
      decision: plan?.reason ?? null,
      pricedAt: priced?.ts ?? null,
    };
  });
  return { name: agent.ens, run: feed.demo?.runId ?? null, engine: "deterministic Monte Carlo; the LLM only translates the term sheet", values };
}

export async function runSkill(feed: Feed, label: string, skill: SkillId, product?: string) {
  if (skill === "get_mandate") return getMandate(feed, label);
  if (skill === "get_status") return getStatus(feed, label);
  if (skill === "get_past_bids") return getPastBids(feed, label);
  return getFairValue(feed, label, product);
}

export const endpoints = (origin: string, label: string) => ({
  a2a: `${origin}/api/agents/${label}/a2a`,
  card: `${origin}/agents/${label}/.well-known/agent-card.json`,
  mcp: `${origin}/api/agents/${label}/mcp`,
});

export async function agentCard(feed: Feed, label: string, origin: string) {
  const agent = agentOf(feed, label);
  const { resolver, owner } = await where(agent.ens);
  const [account, description, accountsRaw, paymentRaw] = await Promise.all([
    readAddr(resolver, agent.ens),
    readText(resolver, agent.ens, "description"),
    readData(resolver, agent.ens, "accounts[11155111]"),
    readData(resolver, agent.ens, "payment-preference"),
  ]);
  const accounts = accountsRaw.length > 2 ? decodeAccounts(accountsRaw) : [];
  const signingKey = accounts.find((a) => getAddress(a) !== getAddress(account)) ?? zeroAddress;
  const blox = await bloxInfo(account).catch(() => ({ isClone: false, owner: zeroAddress as Address }));
  const urls = endpoints(origin, label);
  return {
    protocolVersion: "0.3.0",
    name: agent.ens,
    description: description || `S.P.E.A.R. bidding agent ${agent.ens}`,
    url: urls.a2a,
    preferredTransport: "JSONRPC",
    version: "1.1.0",
    provider: { organization: "S.P.E.A.R.", url: origin },
    documentationUrl: "https://github.com/Wilivms/spear",
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills: SKILLS.map((s) => ({ ...s, tags: [...s.tags], examples: [...s.examples] })),
    ens: {
      name: agent.ens,
      principal: owner,
      governedAccount: `eip155:11155111:${account}`,
      governedAccountIsBloxchainClone: blox.isClone,
      signingKey: `eip155:11155111:${signingKey}`,
      paymentPreference: paymentRaw.length > 2 ? decodeErc7930List(paymentRaw) : [],
      mandateRecord: "spear.mandate",
      statusRecord: "agent-status",
      erc8004: `eip155:11155111:${ERC8004_REGISTRY}#${agent.erc8004Id}`,
      mcp: urls.mcp,
    },
  };
}

export const json = (value: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2), {
    ...init,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", ...(init?.headers ?? {}) },
  });
