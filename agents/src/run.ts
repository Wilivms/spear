import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { encodeAbiParameters, getAddress, keccak256, parseAbi, parseAbiParameters, toHex, type Address } from "viem";
import { DEPLOYMENTS_PATH, ROOT, SEPOLIA, loadDeployments, publicClient, redact } from "../../scripts/lib/env.js";
import { governedCall } from "../../scripts/blox-smoke.js";
import { auctionState, hookAbi, oracleAbi, readMandate } from "./chain.js";
import { STATUS_KEY } from "../../scripts/lib/ens.js";
import { ensureAllowances, planBid, submitBid, type Product } from "./bid.js";
import { PROFILES, type AgentProfile } from "./profiles.js";
import { publishStatus, statusText } from "./status.js";
import { observationTimes, price } from "./pricer.js";
import { verify, payoffAbi, noteAbi } from "./verify.js";
import { vote } from "./vote.js";
import { preparationMargin } from "./margin.js";

export class PreparationLate extends Error {}

const noteTermsAbi = parseAbi(["function termsHash() view returns (bytes32)"]);

export type Clock = () => Promise<number>;
export const chainClock: Clock = async () => Number((await publicClient.getBlock()).timestamp);

const json = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));

let logHook: ((entry: Record<string, unknown>) => unknown) | undefined;
export const onLog = (hook: typeof logHook) => (logHook = hook);

export function logger(runId: string) {
  const dir = resolve(ROOT, "agents", "logs");
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${runId}.jsonl`);
  return {
    file,
    log(entry: Record<string, unknown>) {
      const line = redact(json({ ts: new Date().toISOString(), ...entry }));
      appendFileSync(file, `${line}\n`);
      const { agent, product, step, ...rest } = entry;
      console.log(redact(`[${agent ?? "desk"}] ${product ?? ""} ${step}: ${String(rest.reason ?? rest.summary ?? "")}`));
      logHook?.(entry);
    },
  };
}

async function analyseProduct(key: string, product: any, log: ReturnType<typeof logger>["log"]) {
  const termSheet = readFileSync(resolve(ROOT, product.termsFile), "utf8");
  const onchainHash = await publicClient.readContract({ address: getAddress(product.note), abi: noteTermsAbi, functionName: "termsHash" });
  if (keccak256(toHex(termSheet)) !== onchainHash) {
    log({ product: key, step: "terms", ok: false, reason: "term sheet does not match the note's termsHash" });
    return undefined;
  }
  log({ product: key, step: "terms", ok: true, reason: `term sheet hash matches ${onchainHash.slice(0, 10)}…` });

  const ballot = await vote(termSheet);
  log({
    product: key,
    step: "translate",
    ok: ballot.agreed,
    reason: ballot.reason,
    translations: ballot.translations.map((t) => ({ provider: t.provider, model: t.model, ms: t.ms, dsl: t.dsl, error: t.error })),
    dsl: ballot.dsl,
  });
  if (!ballot.agreed || !ballot.dsl) return undefined;

  const check = await verify(publicClient as any, ballot.dsl, getAddress(product.payoff), getAddress(product.note));
  log({ product: key, step: "verify", ok: check.ok, reason: check.reason, scenarios: check.scenarios, mismatches: check.mismatches });
  if (!check.ok) return undefined;
  return ballot.dsl;
}

type Pending = { profile: AgentProfile; account: Address; key: string; target: Product; fairValue: number };

async function prepareAgent(profile: AgentProfile, key: string, product: any, dsl: any, clock: Clock, log: ReturnType<typeof logger>["log"], dryRun: boolean): Promise<Pending | undefined> {
  const d = loadDeployments();
  const account = getAddress(d.agents[profile.name].account) as Address;
  const now = await clock();
  const [lastLevel, initialLevel, dates] = await Promise.all([
    publicClient.readContract({ address: getAddress(d.oracle), abi: oracleAbi, functionName: "lastLevel" }),
    publicClient.readContract({ address: getAddress(product.payoff), abi: payoffAbi, functionName: "initialLevel" }),
    publicClient.readContract({ address: getAddress(product.note), abi: noteAbi, functionName: "observationDates" }),
  ]);
  const times = observationTimes(dates, now, Number(d.timeScale ?? 1));
  const valuation = price({ dsl, spotRelative: Number(lastLevel) / Number(initialLevel), observationTimes: times, market: profile.market, seed: profile.seed });
  log({
    agent: profile.name,
    product: key,
    step: "price",
    reason: `fair value ${valuation.fairValue.toFixed(3)} USDC/note (±${valuation.stdError.toFixed(3)}, vol ${profile.market.vol}, T ${valuation.maturityYears.toFixed(4)}y)`,
    valuation,
    assumptions: profile.market,
  });

  const target: Product = { key, auction: getAddress(product.auction), hook: getAddress(product.hook), riskClass: Number(product.riskClass) };
  const plan = await planNow(profile, account, target, valuation.fairValue, now, true);
  log({ agent: profile.name, product: key, step: "plan", reason: plan.action === "bid" ? `will bid ${Number(plan.amount) / 1e6} USDC at max ${plan.maxPriceUsdc.toFixed(2)}${plan.ignoresMandate ? " (ignores its mandate)" : ""}` : plan.reason, plan });
  if (dryRun) return undefined;
  if (plan.action !== "bid") {
    await announce(profile, account, key, statusText(key, { action: "abstain", reason: plan.reason }), log);
    return undefined;
  }
  const approvals = await ensureAllowances(profile, account, target.auction, plan.amount);
  if (approvals.length) log({ agent: profile.name, product: key, step: "approve", reason: `${approvals.length} governed approval(s)`, txs: approvals });
  return { profile, account, key, target, fairValue: valuation.fairValue };
}

async function planNow(profile: AgentProfile, account: Address, target: Product, fairValue: number, now: number, beforeOpening: boolean) {
  const [mandate, usedNotional, state] = await Promise.all([
    readMandate(profile.label),
    publicClient.readContract({ address: target.hook, abi: hookAbi, functionName: "notionalOf", args: [account] }) as Promise<bigint>,
    auctionState(target.auction),
  ]);
  const auction = beforeOpening && state.block < state.startBlock ? { ...state, block: state.startBlock } : state;
  return planBid({ profile, product: target, fairValue, mandate, usedNotional, nowSeconds: now, auction });
}

async function bidAgent(pending: Pending, clock: Clock, log: ReturnType<typeof logger>["log"]) {
  const { profile, account, key, target, fairValue } = pending;
  const plan = await planNow(profile, account, target, fairValue, await clock(), false);
  if (plan.action !== "bid") {
    log({ agent: profile.name, product: key, step: "plan", reason: plan.reason, plan });
    return announce(profile, account, key, statusText(key, { action: "abstain", reason: plan.reason }), log);
  }
  const result = await submitBid(profile, account, target, plan);
  const { reason, ...details } = result;
  log({ agent: profile.name, product: key, step: "bid", ok: result.accepted, reason: result.accepted ? `accepted, bid #${result.bidId}` : `rejected: ${reason}`, ...details });
  const text = statusText(key, { action: "bid", amountUsdc: Number(plan.amount) / 1e6, maxPriceUsdc: plan.maxPriceUsdc, accepted: result.accepted, reason });
  await announce(profile, account, key, text, log);
}

async function announce(profile: AgentProfile, account: Address, key: string, text: string, log: ReturnType<typeof logger>["log"]) {
  const resolver = loadDeployments().agents[profile.name].resolver;
  if (!resolver) return;
  try {
    const tx = await publishStatus(profile, account, getAddress(resolver), text);
    log({ agent: profile.name, product: key, step: "status", ok: true, reason: `${STATUS_KEY} = "${text}"`, status: text, tx });
  } catch (error) {
    log({ agent: profile.name, product: key, step: "status", ok: false, reason: error instanceof Error ? error.message.split("\n")[0] : String(error), status: text });
  }
}

export async function runAgents(options: { products?: string[]; agents?: string[]; dryRun?: boolean; clock?: Clock; runId?: string; untilOpen?: () => Promise<void>; minMarginBlocks?: number } = {}) {
  const d = loadDeployments();
  const network = DEPLOYMENTS_PATH.endsWith("sepolia.json") ? "sepolia" : "fork";
  const runId = options.runId ?? `${network}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const { log, file } = logger(runId);
  const clock = options.clock ?? chainClock;
  const keys = options.products ?? Object.keys(d.products).filter((k) => d.products[k].auction);
  const profiles = PROFILES.filter((p) => !options.agents || options.agents.includes(p.name));
  log({ step: "start", reason: `${profiles.map((p) => p.name).join(", ")} on ${keys.join(", ")}`, runId });

  const pending: Pending[] = [];
  for (const key of keys) {
    const product = d.products[key];
    const dsl = await analyseProduct(key, product, log);
    if (!dsl) {
      for (const profile of profiles) log({ agent: profile.name, product: key, step: "abstain", reason: "no verified payoff" });
      continue;
    }
    for (const profile of profiles) {
      try {
        const ready = await prepareAgent(profile, key, product, dsl, clock, log, options.dryRun ?? false);
        if (ready) pending.push(ready);
      } catch (error) {
        log({ agent: profile.name, product: key, step: "error", ok: false, reason: error instanceof Error ? error.message.split("\n")[0] : String(error) });
      }
    }
  }
  if (pending.length) {
    const opens = pending.reduce((m, p) => Math.min(m, Number(d.products[p.key].auctionStartBlock)), Number.MAX_SAFE_INTEGER);
    const margin = preparationMargin(opens, Number(await publicClient.getBlockNumber()), options.minMarginBlocks);
    log({ step: margin.ok ? "ready" : "late", ok: margin.ok, reason: margin.reason, opens: margin.opens, block: margin.block, blocksLeft: margin.blocksLeft });
    if (!margin.ok) throw new PreparationLate(margin.reason);
    await options.untilOpen?.();
  }
  for (const entry of pending) {
    try {
      await bidAgent(entry, clock, log);
    } catch (error) {
      log({ agent: entry.profile.name, product: entry.key, step: "error", ok: false, reason: error instanceof Error ? error.message.split("\n")[0] : String(error) });
    }
  }
  const rogue = profiles.find((p) => !p.respectsMandate);
  if (rogue && !options.dryRun) {
    const account = getAddress(d.agents[rogue.name].account);
    const stranger = getAddress(process.env.SPEAR_STRANGER ?? "0x000000000000000000000000000000000000dEaD");
    const transfer = encodeAbiParameters(parseAbiParameters("address, uint256"), [stranger, 1_000_000_000n]);
    const attempt = await governedCall(rogue.role, account, "usdcTransfer", getAddress(SEPOLIA.mockUsdc), transfer);
    log({ agent: rogue.name, step: "exfiltrate", ok: attempt.ok, reason: attempt.ok ? "USDC left the account" : `blocked by Bloxchain: ${attempt.reason}`, tx: attempt.tx });
  }
  log({ step: "end", reason: file });
  return file;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1]?.split(",");
  runAgents({ products: arg("products"), agents: arg("agents"), runId: arg("run-id")?.[0], dryRun: process.argv.includes("--dry-run") }).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
