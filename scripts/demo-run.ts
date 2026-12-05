import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { encodeAbiParameters, getAddress, parseAbi, parseAbiParameters, type Address } from "viem";
import { existsSync, readFileSync } from "node:fs";
import { DEPLOYMENTS_PATH, IS_MARKET, MAIN_DEPLOYMENTS_PATH, NETWORK, ROOT, SEPOLIA, address, loadDeployments, publicClient, redact, replaceStuck, saveDeployments, sendAs, txUrl } from "./lib/env.js";
import { forgeScript, seedPoolTxs } from "./lib/forge.js";
import { publishFeed } from "./lib/publish.js";
import { provisionAgents } from "./bloxchain.js";
import { setupEns } from "./ens.js";
import { deployProducts } from "./deploy-products.js";
import { governedCall } from "./blox-smoke.js";
import { auctionAbi, oracleAbi } from "../agents/src/chain.js";
import { logger, onLog, runAgents } from "../agents/src/run.js";
import { PAGE, banner, countdown, createDirector } from "./lib/director.js";
import { PROFILES } from "../agents/src/profiles.js";
import { YEAR_SECONDS } from "../agents/src/pricer.js";
import { DEMO_PATH_BPS, scriptedPath, simulatePath } from "./lib/fixings.js";
import { q96ToUsdc } from "../agents/src/bid.js";

const BLOCK_SECONDS = 12;
const MAX_UINT64 = (1n << 64n) - 1n;
const ESCROW_PER_NOTE_USDC: Record<string, bigint> = { cpn: 200n, fin: 135n, kirc: 110n };

const usdcAbi = parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 amount) returns (bool)", "function allowance(address owner, address spender) view returns (uint256)", "function balanceOf(address owner) view returns (uint256)"]);
const noteAbi = parseAbi([
  "function fund(uint256 amount)",
  "function escrow() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function settle()",
  "function settled() view returns (bool)",
  "function fullPayoffPerNote() view returns (uint256)",
  "function redemptionPerNote() view returns (uint256)",
  "function withdrawExcess() returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function maturity() view returns (uint64)",
  "function observationDates() view returns (uint64[])",
  "function issueDate() view returns (uint64)",
  "function issueConfirmed() view returns (bool)",
  "function confirmIssue(uint64 date)",
]);
const fixingAbi = parseAbi(["function recordFixing(uint64 date, uint256 level)", "function hasFixing(uint64 date) view returns (bool)"]);
const marketOracleAbi = parseAbi([
  "function observationDates() view returns (uint64[])",
  "function hasFixing(uint64 date) view returns (bool)",
  "function fix(uint256 index) returns (uint256)",
  "function fixing(uint64 date) view returns ((uint256 level, uint80 roundId, uint64 updatedAt, uint64 fixedAt, address fixer))",
]);
const DAY = 86_400;
export const MARKET_HOUR_UTC = 14;

const arg = (name: string, fallback: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
const flag = (name: string) => process.argv.includes(`--${name}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Countdown = { label: string; page: string; seconds: () => Promise<number> };
let directing = false;

async function waitFor(label: string, check: () => Promise<boolean>, log: (e: Record<string, unknown>) => void, next?: Countdown) {
  const ready = () => check().catch(() => false);
  if (await ready()) return;
  log({ step: "wait", reason: label });
  if (directing && next) banner(`next: ${next.label}`, next.page);
  while (!(await ready())) {
    if (directing && next) countdown(next.label, next.page, await next.seconds().catch(() => 0));
    await sleep(directing ? 3_000 : 15_000);
  }
  if (directing && next && process.stdout.isTTY) process.stdout.write("\n");
}

const blocksAway = (target: bigint) => async () => Number(target - (await publicClient.getBlockNumber())) * BLOCK_SECONDS;
const secondsAway = (target: bigint) => async () => Number(target - (await publicClient.getBlock()).timestamp);

const blockAtLeast = (target: bigint) => async () => (await publicClient.getBlockNumber()) >= target;
const timeAtLeast = (target: bigint) => async () => (await publicClient.getBlock()).timestamp >= target;

function setDemo(update: (demo: Record<string, any>) => void) {
  saveDeployments((d) => {
    d.demo ??= {};
    update(d.demo);
  });
}

export function marketDates(fromSeconds: number, firstDayOffset = 2) {
  const midnight = Math.floor(fromSeconds / DAY) * DAY;
  return [0, 1, 2].map((i) => midnight + (firstDayOffset + i) * DAY + MARKET_HOUR_UTC * 3_600);
}

async function marketDeployStep(log: (e: Record<string, unknown>) => void) {
  if (!existsSync(DEPLOYMENTS_PATH)) {
    const main = JSON.parse(readFileSync(MAIN_DEPLOYMENTS_PATH, "utf8"));
    saveDeployments((d) => Object.assign(d, { chainId: main.chainId, agents: main.agents, ens: main.ens }));
  }
  const startDelay = arg("start-delay", 90);
  const auctionBlocks = arg("auction-blocks", 100);
  const listed = process.argv.find((a) => a.startsWith("--market-dates="))?.split("=")[1];
  const dates = listed ? listed.split(",").map(Number) : marketDates(Number((await publicClient.getBlock()).timestamp));
  const fresh = deployProducts({ auctionStartDelayBlocks: startDelay, auctionBlocks, firstObservationDelay: 0, observationSpacing: 0, timeScale: 1, marketDates: dates });
  setDemo((demo) => {
    for (const key of Object.keys(demo)) delete demo[key];
    Object.assign(demo, { startedAt: new Date().toISOString(), timeScale: 1, pathKind: "chainlink", path: {}, steps: {} });
  });
  log({ step: "deploy", reason: `market series: 3 notes on Chainlink ETH/USD, fixings ${dates.map((t) => new Date(t * 1000).toISOString().slice(0, 16)).join(", ")} UTC, initial level ${(Number(fresh.initialLevel) / 1e8).toFixed(2)}`, products: fresh.products, oracle: fresh.oracle, dates });
}

async function marketFixings(oracle: Address, log: (e: Record<string, unknown>) => void) {
  const dates = (await publicClient.readContract({ address: oracle, abi: marketOracleAbi, functionName: "observationDates" })) as bigint[];
  for (const [i, date] of dates.entries()) {
    if (await publicClient.readContract({ address: oracle, abi: marketOracleAbi, functionName: "hasFixing", args: [date] })) continue;
    const now = (await publicClient.getBlock()).timestamp;
    if (now < date && !flag("wait")) {
      log({ step: "pending", reason: `market fixing ${i + 1} due ${new Date(Number(date) * 1000).toISOString()}: anyone can trigger it from /live once the date has passed` });
      return false;
    }
    await waitFor(`market fixing ${i + 1} at ${new Date(Number(date) * 1000).toISOString()}`, timeAtLeast(date), log);
    if (await publicClient.readContract({ address: oracle, abi: marketOracleAbi, functionName: "hasFixing", args: [date] })) continue;
    const { hash } = await sendAs("DEPLOYER", { address: oracle, abi: marketOracleAbi, functionName: "fix", args: [BigInt(i)] });
    const f = (await publicClient.readContract({ address: oracle, abi: marketOracleAbi, functionName: "fixing", args: [date] })) as any;
    log({ agent: "oracle", step: "fixing", reason: `Chainlink fixing ${i + 1}: ${(Number(f.level) / 1e8).toFixed(2)} USD, round ${f.roundId}, triggered by the run because nobody had`, date: date.toString(), level: f.level.toString(), roundId: f.roundId.toString(), tx: txUrl(hash) });
  }
  return true;
}

async function deployStep(log: (e: Record<string, unknown>) => void) {
  const startDelay = arg("start-delay", 120);
  const auctionBlocks = arg("auction-blocks", 100);
  const gap = arg("gap", 300);
  const spacing = arg("spacing", 600);
  const auctionSeconds = (startDelay + auctionBlocks) * BLOCK_SECONDS;
  const firstObservationDelay = auctionSeconds + gap;
  const maturityOffset = firstObservationDelay + 2 * spacing;
  const timeScale = Math.round((arg("horizon-years", 1) * YEAR_SECONDS) / maturityOffset);
  const fresh = deployProducts({ auctionStartDelayBlocks: startDelay, auctionBlocks, firstObservationDelay, observationSpacing: spacing, timeScale, issueDelay: auctionSeconds });
  const dates = Object.values<any>(fresh.products).flatMap((p) => p.observationDates.map(Number));
  const random = flag("random-path");
  const path = random
    ? simulatePath(BigInt(fresh.initialLevel), Number(fresh.strikeDate), dates, arg("vol", 0.2), timeScale, arg("seed", 2026))
    : scriptedPath(BigInt(fresh.initialLevel), dates);
  setDemo((demo) => {
    for (const key of Object.keys(demo)) delete demo[key];
    Object.assign(demo, { startedAt: new Date().toISOString(), timeScale, pathKind: random ? "simulated" : "scripted", ...(random ? { vol: arg("vol", 0.2), seed: arg("seed", 2026) } : { pathBps: DEMO_PATH_BPS }), path, steps: {} });
  });
  log({ step: "deploy", reason: `3 notes and 3 auctions deployed, maturity in ${Math.round(maturityOffset / 60)} min, time scale ${timeScale}x`, products: fresh.products, path });
}

async function topUpAgents(productCount: number, log: (e: Record<string, unknown>) => void) {
  const d = loadDeployments();
  for (const profile of PROFILES) {
    const account = getAddress(d.agents[profile.name].account);
    const needed = BigInt(profile.budgetUsdc * productCount) * 1_000_000n;
    const balance = await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "balanceOf", args: [account] });
    if (balance >= needed) continue;
    const { hash } = await sendAs("DEPLOYER", { address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "mint", args: [account, needed - balance] });
    log({ agent: profile.name, step: "top-up", reason: `test USDC topped up to ${Number(needed) / 1e6}`, tx: txUrl(hash) });
  }
}

async function fundEscrow(key: string, note: Address, log: (e: Record<string, unknown>) => void) {
  const [supply, escrow] = await Promise.all([
    publicClient.readContract({ address: note, abi: noteAbi, functionName: "totalSupply" }),
    publicClient.readContract({ address: note, abi: noteAbi, functionName: "escrow" }),
  ]);
  const target = (supply * ESCROW_PER_NOTE_USDC[key] * 1_000_000n) / 10n ** 18n;
  if (escrow >= target) return;
  const missing = target - escrow;
  await sendAs("DEPLOYER", { address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "mint", args: [address("DEPLOYER"), missing] });
  await sendAs("DEPLOYER", { address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "approve", args: [note, missing] });
  await waitFor(`allowance for ${key} escrow`, async () => (await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "allowance", args: [address("DEPLOYER"), note] })) >= missing, log);
  const { hash } = await sendAs("DEPLOYER", { address: note, abi: noteAbi, functionName: "fund", args: [missing] });
  log({ agent: "issuer", product: key, step: "escrow", reason: `escrow funded to ${Number(target) / 1e6} USDC (${ESCROW_PER_NOTE_USDC[key]} per note)`, tx: txUrl(hash) });
}

async function exitHints(read: (functionName: string, args?: unknown[]) => Promise<any>, bid: any): Promise<[bigint, bigint]> {
  const maxPrice = BigInt(bid.maxPrice);
  let block = BigInt(await read("lastCheckpointedBlock"));
  let checkpoint = await read("checkpoints", [block]);
  while (BigInt(checkpoint.clearingPrice) >= maxPrice && BigInt(checkpoint.prev) !== 0n) {
    block = BigInt(checkpoint.prev);
    checkpoint = await read("checkpoints", [block]);
  }
  let outbid = 0n;
  let cursor = BigInt(checkpoint.next);
  while (cursor !== 0n && cursor !== MAX_UINT64) {
    const next = await read("checkpoints", [cursor]);
    if (BigInt(next.clearingPrice) > maxPrice) {
      outbid = cursor;
      break;
    }
    cursor = BigInt(next.next);
  }
  return [block, outbid];
}

export async function closeAuction(key: string, auction: Address, log: (e: Record<string, unknown>) => void) {
  const read = (functionName: string, args: unknown[] = []) => publicClient.readContract({ address: auction, abi: auctionAbi, functionName, args } as any) as Promise<any>;
  await sendAs("DEPLOYER", { address: auction, abi: auctionAbi, functionName: "checkpoint" }).catch(() => undefined);
  const [clearingPrice, graduated, nextBidId] = await Promise.all([read("clearingPrice"), read("isGraduated"), read("nextBidId")]);
  const bids: Record<string, unknown>[] = [];
  for (let id = 0n; id < BigInt(nextBidId); id++) {
    let bid = await read("bids", [id]);
    if (BigInt(bid.exitedBlock) === 0n) {
      const request =
        BigInt(bid.maxPrice) > BigInt(clearingPrice) || !graduated
          ? { functionName: "exitBid", args: [id] }
          : { functionName: "exitPartiallyFilledBid", args: [id, ...(await exitHints(read, bid))] };
      await sendAs("DEPLOYER", { address: auction, abi: auctionAbi, ...request }).catch((e) =>
        log({ product: key, step: "exit", ok: false, reason: `bid ${id}: ${String(e.shortMessage ?? e.message).split("\n")[0]}` }),
      );
      bid = await read("bids", [id]);
    }
    if (BigInt(bid.tokensFilled) > 0n) {
      await sendAs("DEPLOYER", { address: auction, abi: auctionAbi, functionName: "claimTokens", args: [id] }).catch(() => undefined);
    }
    bids.push({ id, owner: bid.owner, maxPrice: bid.maxPrice, tokensFilled: bid.tokensFilled });
  }
  for (const functionName of ["sweepCurrency", "sweepUnsoldTokens"]) {
    await sendAs("DEPLOYER", { address: auction, abi: auctionAbi, functionName }).catch(() => undefined);
  }
  log({ product: key, step: "auction-closed", reason: `${bids.length} bid(s), clearing ${q96ToUsdc(BigInt(clearingPrice)).toFixed(2)} USDC/note, graduated ${graduated}`, clearingPrice, bids });
  return BigInt(clearingPrice);
}

function seedPool(key: string, note: Address, priceQ96: bigint, poolNotes: bigint, log: (e: Record<string, unknown>) => void, attempts = 3): Record<string, string | undefined> | undefined {
  const { result, output } = forgeScript("script/SeedPool.s.sol", { POOL_NOTE: note, POOL_PRICE_Q96: priceQ96.toString(), POOL_NOTE_AMOUNT: (poolNotes * 10n ** 18n).toString() });
  const pick = (name: string) => result.stdout?.match(new RegExp(`${name}=(\\S+)`))?.[1];
  if (result.status !== 0 || !pick("POOL_ID")) {
    if (attempts > 1) return seedPool(key, note, priceQ96, poolNotes, log, attempts - 1);
    const detail = output.split("\n").filter((l) => /Error|error|revert|fail/i.test(l)).slice(-4).join(" | ");
    log({ product: key, step: "pool", ok: false, reason: `v4 pool seeding failed: ${detail.slice(0, 300)}` });
    return undefined;
  }
  const txs = seedPoolTxs();
  const pool = { poolId: pick("POOL_ID"), positionId: pick("POSITION_ID"), liquidity: pick("LIQUIDITY"), usdc: pick("USDC_AMOUNT"), ...txs };
  log({ product: key, step: "pool", ok: true, reason: `Uniswap v4 pool note/USDC seeded at the clearing price, position #${pool.positionId}`, ...pool, tx: txs.liquidityTx ? txUrl(txs.liquidityTx) : undefined });
  return pool;
}

export async function confirmIssue(products: [string, any][], lead: number, log: (e: Record<string, unknown>) => void) {
  const read = (note: Address, functionName: "issueConfirmed" | "issueDate" | "observationDates") => publicClient.readContract({ address: note, abi: noteAbi, functionName }) as Promise<any>;
  const states = await Promise.all(products.map(async ([key, p]) => ({ key, note: getAddress(p.note), confirmed: (await read(getAddress(p.note), "issueConfirmed")) as boolean, issueDate: (await read(getAddress(p.note), "issueDate")) as bigint })));
  const already = states.find((s) => s.confirmed && s.issueDate > 0n)?.issueDate;
  const issueAt = already ?? (await publicClient.getBlock()).timestamp + BigInt(lead);
  for (const s of states) {
    if (s.confirmed) continue;
    const { hash } = await sendAs("DEPLOYER", { address: s.note, abi: noteAbi, functionName: "confirmIssue", args: [issueAt] });
    log({ agent: "issuer", product: s.key, step: "issue", reason: `issue date confirmed at the real close of the auctions (${new Date(Number(issueAt) * 1000).toISOString()}), observation dates shifted to it`, issueDate: issueAt.toString(), tx: txUrl(hash) });
  }
  const moved = Object.fromEntries(await Promise.all(states.map(async (s) => [s.key, ((await read(s.note, "observationDates")) as bigint[]).map(Number)] as const)));
  saveDeployments((d) => {
    const before = [...new Set(Object.values<any>(d.products).flatMap((p) => p.observationDates.map(Number)))].sort((a, b) => a - b);
    const after = [...new Set(Object.values(moved).flat())].sort((a, b) => a - b);
    for (const [key, dates] of Object.entries(moved)) Object.assign(d.products[key], { observationDates: dates, issueDate: Number(issueAt) });
    if (d.demo?.path && before.length === after.length) {
      const path = d.demo.path as Record<string, string>;
      d.demo.path = Object.fromEntries(before.map((date, i) => [String(after[i]), path[String(date)]]));
    }
  });
  return issueAt;
}

const newRunId = () => `${NETWORK}-${IS_MARKET ? "market" : "demo"}-${new Date().toISOString().replace(/[:.]/g, "-")}`;

async function main() {
  const fresh = flag("fresh") || !loadDeployments().demo?.path;
  const pendingRunId = fresh ? newRunId() : loadDeployments().demo.runId ?? newRunId();
  let stopWatching = () => {};
  if (flag("director")) {
    directing = true;
    const director = createDirector(resolve(ROOT, "agents", "logs", `${pendingRunId}.cues.json`), () => loadDeployments() as any);
    onLog(director.onLog);
    stopWatching = director.watchOutsiders([address("DEPLOYER"), address("BROADCASTER"), address("FIXING_AGENT")]);
    banner("director mode: cues in agents/logs/" + `${pendingRunId}.cues.json`, "terminal");
  }
  const watcher = spawn(process.execPath, ["--import", "tsx", "scripts/watch-stuck.ts", `--log=${resolve(ROOT, "agents", "logs", `${pendingRunId}.jsonl`)}`, `--after=${arg("stuck-after", 180)}`, ...(directing ? ["--director"] : [])], { cwd: ROOT, stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const stopAll = () => {
    stopWatching();
    watcher.kill();
  };
  process.on("exit", () => watcher.kill());
  for (const role of ["DEPLOYER", "BROADCASTER", "FIXING_AGENT", "HUMAN_OWNER"] as const) await replaceStuck(role, logger(pendingRunId).log);
  if (fresh) {
    const runId = pendingRunId;
    await (IS_MARKET ? marketDeployStep : deployStep)(logger(runId).log);
    if (directing && !IS_MARKET) banner("try to bid with your own wallet now", `${PAGE.live} (sandbox auction, open to everyone)`);
    setDemo((demo) => (demo.runId = runId));
    if (flag("publish")) publishFeed("new run deployed", logger(runId).log);
  }
  const runId = loadDeployments().demo.runId ?? newRunId();
  setDemo((demo) => (demo.runId = runId));
  const { log } = logger(runId);
  const steps = () => loadDeployments().demo.steps as Record<string, any>;
  const mark = (name: string, value: unknown = true) => setDemo((demo) => (demo.steps[name] = value));

  await provisionAgents();
  await setupEns();
  await provisionAgents();
  const d = loadDeployments();
  const products = Object.entries<any>(d.products).filter(([, p]) => p.auction);

  for (const [key, p] of products) await fundEscrow(key, getAddress(p.note), log);
  if (!steps().bids) {
    await topUpAgents(products.length, log);
    const start = products.reduce((m, [, p]) => (BigInt(p.auctionStartBlock) > m ? BigInt(p.auctionStartBlock) : m), 0n);
    await runAgents({ runId, minMarginBlocks: arg("min-margin", 10), untilOpen: () => waitFor(`auctions open at block ${start}`, blockAtLeast(start), log, { label: "auctions open", page: PAGE.auction, seconds: blocksAway(start) }) });
    mark("bids");
    if (flag("publish")) publishFeed("bids placed", log);
  }

  const end = products.reduce((m, [, p]) => (BigInt(p.auctionEndBlock) > m ? BigInt(p.auctionEndBlock) : m), 0n);
  await waitFor(`auctions end at block ${end}`, blockAtLeast(end), log, { label: "auctions close", page: PAGE.auction, seconds: blocksAway(end) });
  for (const [key, p] of products) {
    if (steps()[`closed-${key}`]) continue;
    const clearing = await closeAuction(key, getAddress(p.auction), log);
    mark(`closed-${key}`, clearing.toString());
  }
  if (!flag("skip-pool")) {
    for (const [key, p] of products) {
      if (steps()[`pool-${key}`]) continue;
      const pool = seedPool(key, getAddress(p.note), BigInt(steps()[`closed-${key}`]), BigInt(p.poolNotes ?? 100), log);
      if (pool) mark(`pool-${key}`, pool);
    }
  }

  if (!IS_MARKET && !steps().issued) {
    const issueAt = await confirmIssue(products, arg("issue-lead", 120), log);
    mark("issued", issueAt.toString());
  }

  if (flag("publish") && !steps()["published-pools"]) {
    publishFeed("auctions closed, pools seeded", log);
    mark("published-pools");
  }

  if (IS_MARKET && !(await marketFixings(getAddress(d.oracle), log))) {
    stopAll();
    return;
  }
  const path = loadDeployments().demo.path as Record<string, string>;
  for (const [date, level] of Object.entries(path).sort(([a], [b]) => Number(a) - Number(b))) {
    const hasFixing = await publicClient.readContract({ address: getAddress(d.oracle), abi: fixingAbi, functionName: "hasFixing", args: [BigInt(date)] });
    if (hasFixing) continue;
    await waitFor(`observation ${new Date(Number(date) * 1000).toISOString()}`, timeAtLeast(BigInt(date)), log, { label: "next fixing", page: PAGE.site, seconds: secondsAway(BigInt(date)) });
    const { hash } = await sendAs("FIXING_AGENT", { address: getAddress(d.oracle), abi: fixingAbi, functionName: "recordFixing", args: [BigInt(date), BigInt(level)] });
    log({ agent: "oracle", step: "fixing", reason: `fixing ${(Number(level) / 1e8).toFixed(2)} (${((Number(level) / Number(d.initialLevel)) * 100).toFixed(2)}% of initial)`, date, level, tx: txUrl(hash) });
  }

  for (const [key, p] of products) {
    const note = getAddress(p.note);
    const maturity = await publicClient.readContract({ address: note, abi: noteAbi, functionName: "maturity" });
    await waitFor(`${key} maturity`, timeAtLeast(BigInt(maturity)), log, { label: "settlement", page: PAGE.site, seconds: secondsAway(BigInt(maturity)) });
    if (!(await publicClient.readContract({ address: note, abi: noteAbi, functionName: "settled" }))) {
      const { hash } = await sendAs("DEPLOYER", { address: note, abi: noteAbi, functionName: "settle" });
      const [full, paid] = await Promise.all([
        publicClient.readContract({ address: note, abi: noteAbi, functionName: "fullPayoffPerNote" }),
        publicClient.readContract({ address: note, abi: noteAbi, functionName: "redemptionPerNote" }),
      ]);
      log({ product: key, step: "settle", reason: `payoff ${(Number(full) / 1e6).toFixed(4)} USDC/note, paid ${(Number(paid) / 1e6).toFixed(4)}`, full, paid, tx: txUrl(hash) });
    }
    for (const profile of PROFILES) {
      const account = getAddress(d.agents[profile.name].account);
      const balance = await publicClient.readContract({ address: note, abi: noteAbi, functionName: "balanceOf", args: [account] });
      if (balance === 0n) continue;
      const result = await governedCall(profile.role, account, "redeemNote", note, encodeAbiParameters(parseAbiParameters("uint256"), [balance]));
      log({ agent: profile.name, product: key, step: "redeem", ok: result.ok, reason: result.ok ? `redeemed ${Number(balance) / 1e18} notes` : result.reason, tx: result.tx });
    }
    if (!steps()[`excess-${key}`]) {
      const { hash } = await sendAs("DEPLOYER", { address: note, abi: noteAbi, functionName: "withdrawExcess" });
      log({ agent: "issuer", product: key, step: "withdraw-excess", reason: "issuer withdrew the escrow above what the remaining notes are owed", tx: txUrl(hash) });
      mark(`excess-${key}`);
    }
  }
  log({ step: "done", reason: "demo cycle complete: issue, auction, bids, fixings, settlement, redemption" });
  if (flag("publish")) publishFeed("cycle complete", log);
  stopAll();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(redact(error instanceof Error ? error.message.split("\n").slice(0, 3).join("\n") : String(error)));
    process.exit(1);
  });
}
