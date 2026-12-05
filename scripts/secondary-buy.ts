import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { encodeAbiParameters, formatUnits, getAddress, parseAbi, parseAbiParameters, parseEventLogs, type Address } from "viem";
import { IS_MARKET, ROOT, SEPOLIA, loadDeployments, publicClient, saveDeployments, txUrl } from "./lib/env.js";
import { forgeScript } from "./lib/forge.js";
import { banner, PAGE } from "./lib/director.js";
import { provisionAgents } from "./bloxchain.js";
import { governed } from "../agents/src/bid.js";
import { erc20Abi, hookAbi, readMandate } from "../agents/src/chain.js";
import { PROFILES } from "../agents/src/profiles.js";
import { observationTimes, price } from "../agents/src/pricer.js";
import { planSecondary, reservesFrom } from "../agents/src/secondary.js";
import { productName, publishStatus } from "../agents/src/status.js";
import { logger } from "../agents/src/run.js";
import { noteAbi } from "../agents/src/verify.js";

export const STATE_VIEW = getAddress("0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c");
export const APPROVED_USDC = 70_000_000n;

const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128)",
]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
export const buyerAbi = parseAbi([
  "function buy(address note, uint256 maxUsdcIn, uint256 notesOut) returns (uint256)",
  "event Bought(address indexed buyer, address indexed note, uint256 notes, uint256 usdcPaid)",
]);

const flag = (name: string) => process.argv.includes(`--${name}`);
const directing = flag("director");
const say = (title: string, page?: string, links: string[] = []) => directing && banner(title, page, links);
const ORDER = ["cpn", "fin", "kirc"];

async function setup() {
  let d = loadDeployments();
  if (!d.poolBuyer) {
    const out = resolve(ROOT, "deployments", `buyer-${Date.now()}.tmp.json`);
    const notes = ORDER.map((key) => getAddress(d.products[key].note)).join(",");
    const { result, output } = forgeScript("script/DeployPoolBuyer.s.sol", { POOL_NOTES: notes, DEPLOYMENTS_FILE: out }, [out]);
    if (result.status !== 0 || !existsSync(out)) throw new Error(`forge DeployPoolBuyer failed:\n${output.split("\n").filter((l) => /rror|revert/i.test(l)).slice(-6).join("\n")}`);
    const { poolBuyer } = JSON.parse(readFileSync(out, "utf8"));
    rmSync(out);
    const fromBlock = (await publicClient.getBlockNumber()) - 5n;
    saveDeployments((m) => Object.assign(m, { poolBuyer, poolBuyerBlock: Number(fromBlock) }));
    console.log(`SpearPoolBuyer deployed at ${poolBuyer}`);
    d = loadDeployments();
  }
  await provisionAgents();
  const alpha = PROFILES[0];
  const account = getAddress(d.agents.alpha.account);
  const buyer = getAddress(d.poolBuyer);
  const allowance = await publicClient.readContract({ address: getAddress(SEPOLIA.mockUsdc), abi: erc20Abi, functionName: "allowance", args: [account, buyer] });
  if (allowance === 0n && !(await spentOnPools(account, buyer, BigInt(d.poolBuyerBlock))).length) {
    const hash = await governed(alpha, account, "usdcApprove", getAddress(SEPOLIA.mockUsdc), encodeAbiParameters(parseAbiParameters("address, uint256"), [buyer, APPROVED_USDC]), "HUMAN_OWNER");
    console.log(`owner approved ${formatUnits(APPROVED_USDC, 6)} USDC from alpha's account to SpearPoolBuyer: ${txUrl(hash)}`);
  } else console.log(`alpha's allowance to SpearPoolBuyer: ${formatUnits(allowance, 6)} USDC`);
}

async function spentOnPools(account: Address, buyer: Address, fromBlock: bigint) {
  const logs = await publicClient.getLogs({ address: buyer, event: buyerAbi[1], args: { buyer: account }, fromBlock, toBlock: "latest" });
  return logs.map((l) => ({ note: l.args.note!, notes: l.args.notes!, usdcPaid: l.args.usdcPaid!, tx: l.transactionHash }));
}

function verifiedDsl(runId: string, key: string) {
  const entries = readFileSync(resolve(ROOT, "agents", "logs", `${runId}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const verified = entries.some((e) => e.product === key && e.step === "verify" && e.ok);
  const translation = entries.find((e) => e.product === key && e.step === "translate" && e.ok);
  if (!verified || !translation?.dsl) throw new Error(`no verified payoff for ${key} in ${runId}`);
  return translation.dsl;
}

async function buy() {
  const d = loadDeployments();
  if (!d.poolBuyer) throw new Error("SpearPoolBuyer not deployed: run with --setup first");
  const dry = flag("dry-run");
  const log = dry ? (e: Record<string, unknown>) => console.log(`[${e.agent ?? "desk"}] ${e.product ?? ""} ${e.step}: ${e.reason}`) : logger(d.demo.runId).log;
  const alpha = PROFILES[0];
  const account = getAddress(d.agents.alpha.account);
  const buyer = getAddress(d.poolBuyer);
  const usdc = getAddress(SEPOLIA.mockUsdc);

  say("alpha reprices the market series", PAGE.terminal);
  const [block, round, mandate] = await Promise.all([
    publicClient.getBlock(),
    publicClient.readContract({ address: getAddress(d.priceFeed), abi: feedAbi, functionName: "latestRoundData" }),
    readMandate(alpha.label),
  ]);
  const now = Number(block.timestamp);
  const spot = Number(round[1]);
  const primary = await Promise.all(ORDER.map((key) => publicClient.readContract({ address: getAddress(d.products[key].hook), abi: hookAbi, functionName: "notionalOf", args: [account] }) as Promise<bigint>));
  const bought = await spentOnPools(account, buyer, BigInt(d.poolBuyerBlock));
  let used = Number(primary.reduce((a, b) => a + b, 0n) + bought.reduce((a, b) => a + b.usdcPaid, 0n)) / 1e6;
  log({
    agent: alpha.name,
    step: "secondary-mandate",
    reason: `mandate: max notional ${Number(mandate?.maxNotional ?? 0n) / 1e6} USDC, risk class ≤ ${mandate?.maxRiskClass}, expires ${mandate ? new Date(Number(mandate.expiry) * 1000).toISOString().slice(0, 10) : "n/a"}; used ${used.toFixed(2)} USDC (primary bids on this series plus earlier pool buys)`,
  });

  const outcomes: string[] = [];
  for (const key of ORDER) {
    const p = d.products[key];
    const note = getAddress(p.note);
    const dates = await publicClient.readContract({ address: note, abi: noteAbi, functionName: "observationDates" });
    const valuation = price({ dsl: verifiedDsl(d.demo.runId, key), spotRelative: spot / Number(d.initialLevel), observationTimes: observationTimes(dates, now, 1), market: alpha.market, seed: alpha.seed });
    const poolId = d.demo.steps[`pool-${key}`].poolId;
    const [slot0, liquidity, allowance] = await Promise.all([
      publicClient.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] }),
      publicClient.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getLiquidity", args: [poolId] }),
      publicClient.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [account, buyer] }),
    ]);
    const pool = reservesFrom(slot0[0], liquidity, BigInt(note) < BigInt(usdc));
    log({
      agent: alpha.name,
      product: key,
      step: "secondary-price",
      reason: `fair value ${valuation.fairValue.toFixed(3)} USDC/note with ETH at ${(spot / 1e8).toFixed(2)} (${((spot / Number(d.initialLevel)) * 100).toFixed(2)}% of strike), T ${valuation.maturityYears.toFixed(4)}y; pool holds ${pool.notes.toFixed(2)} notes and ${pool.usdc.toFixed(2)} USDC`,
      valuation,
    });
    const plan = planSecondary({ profile: alpha, productName: key.toUpperCase(), riskClass: Number(p.riskClass), fairValue: valuation.fairValue, mandate, usedNotionalUsdc: used, budgetUsdc: Number(allowance) / 1e6, nowSeconds: now, pool });
    if (plan.action === "skip") {
      log({ agent: alpha.name, product: key, step: "secondary-skip", reason: plan.reason, plan });
      say(`alpha does not buy ${key.toUpperCase()}`, PAGE.terminal, [plan.reason]);
      outcomes.push(`no ${key.toUpperCase()}: ${plan.short}`);
      continue;
    }
    log({ agent: alpha.name, product: key, step: "secondary-plan", reason: plan.reason, plan });
    if (dry) continue;
    say(`alpha buys ${plan.notes.toFixed(2)} ${key.toUpperCase()} on the v4 pool`, PAGE.terminal, [plan.reason]);
    const notesRaw = BigInt(Math.round(plan.notes * 100)) * 10n ** 16n;
    const maxRaw = BigInt(Math.floor(plan.maxUsdcIn * 1e6));
    const hash = await governed(alpha, account, "poolBuy", buyer, encodeAbiParameters(parseAbiParameters("address, uint256, uint256"), [note, maxRaw, notesRaw]));
    const receipt = await publicClient.getTransactionReceipt({ hash });
    const event = parseEventLogs({ abi: buyerAbi, logs: receipt.logs, eventName: "Bought" })[0];
    const paid = Number(event?.args.usdcPaid ?? 0n) / 1e6;
    used += paid;
    log({ agent: alpha.name, product: key, step: "secondary-buy", reason: `bought ${plan.notes.toFixed(2)} ${productName(key)} for ${paid.toFixed(2)} USDC (average ${(paid / plan.notes).toFixed(2)}), marginal price now ${plan.marginalAfter.toFixed(2)}, limit ${plan.limit.toFixed(2)}`, tx: txUrl(hash) });
    say(`bought ${plan.notes.toFixed(2)} ${key.toUpperCase()} for ${paid.toFixed(2)} usdc`, PAGE.etherscan, [txUrl(hash)]);
    outcomes.push(`bought ${plan.notes.toFixed(2)} ${key.toUpperCase()} at ${(paid / plan.notes).toFixed(2)}, up to my limit ${plan.limit.toFixed(2)}`);
  }

  if (dry) return;
  const text = `v4 pools: ${outcomes.join("; ")}. I buy until the marginal price reaches fair value minus 150 bps.`;
  const status = await publishStatus(alpha, account, getAddress(d.agents.alpha.resolver), text);
  log({ agent: alpha.name, step: "status", reason: `agent-status = "${text}"`, tx: status });
  say("alpha's agent-status updated", `${PAGE.live}, fleet board`, [status]);
  say("secondary market", `${PAGE.live}, section 6`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!IS_MARKET) {
    console.error("run with SPEAR_DEPLOYMENTS=sepolia-market.json");
    process.exit(1);
  }
  (flag("setup") ? setup() : buy()).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
