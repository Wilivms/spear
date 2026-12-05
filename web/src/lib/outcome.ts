import { getAddress, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { client } from "./chain";
import { txHash, type Feed, type ProductKey } from "./feed";
import { readLogs } from "./logs";

const fixingEvent = parseAbiItem("event FixingRecorded(uint64 indexed date, uint256 level)");
const settledEvent = parseAbiItem("event Settled(uint256 fullPayoffPerNote, uint256 redemptionPerNote)");
const redeemedEvent = parseAbiItem("event Redeemed(address indexed holder, uint256 notes, uint256 usdcAmount)");
const payoffAbi = parseAbi(["function initialLevel() view returns (uint256)", "function knockOutBps() view returns (uint256)", "function barrierBps() view returns (uint256)"]);

const BARRIERS: Partial<Record<ProductKey, { label: string; getter: "knockOutBps" | "barrierBps"; bps: bigint; hit: (ratioBps: bigint, barrier: bigint) => boolean }>> = {
  fin: { label: "knocked out", getter: "knockOutBps", bps: 13_000n, hit: (r, b) => r >= b },
  kirc: { label: "knocked in", getter: "barrierBps", bps: 6_000n, hit: (r, b) => r <= b },
};

const LOOKBACK_BLOCKS = 600n;

export type Fixing = { date: number; ratio: number; tx: Hex };
export type Redemption = { holder: Address; ens?: string; notes: number; usdc: number; tx: Hex };
export type Outcome = {
  fixings: Fixing[];
  event?: { label: string; ratio: number; index: number; barrier: number };
  final?: number;
  paid?: number;
  settleTx?: Hex;
  redemptions: Redemption[];
  source: "chain" | "feed";
};

export async function readOutcome(feed: Feed, key: ProductKey): Promise<Outcome> {
  try {
    return await chainOutcome(feed, key);
  } catch {
    return feedOutcome(feed, key);
  }
}

async function chainOutcome(feed: Feed, key: ProductKey): Promise<Outcome> {
  const product = feed.products[key];
  const note = getAddress(product.note);
  const payoff = getAddress(product.payoff);
  const start = BigInt(product.auctionStartBlock ?? 0);
  const fromBlock = start > LOOKBACK_BLOCKS ? start - LOOKBACK_BLOCKS : 0n;
  const barrier = BARRIERS[key];
  const [initial, barrierBps, fixingLogs, settledLogs, redeemedLogs] = await Promise.all([
    client.readContract({ address: payoff, abi: payoffAbi, functionName: "initialLevel" }),
    barrier ? client.readContract({ address: payoff, abi: payoffAbi, functionName: barrier.getter }) : Promise.resolve(undefined),
    readLogs(fromBlock, (c, from, to) => c.getLogs({ address: getAddress(feed.oracle), event: fixingEvent, fromBlock: from, toBlock: to })),
    readLogs(fromBlock, (c, from, to) => c.getLogs({ address: note, event: settledEvent, fromBlock: from, toBlock: to })),
    readLogs(fromBlock, (c, from, to) => c.getLogs({ address: note, event: redeemedEvent, fromBlock: from, toBlock: to })),
  ]);
  const posted = new Map(fixingLogs.map((log) => [Number(log.args.date), { level: log.args.level!, tx: log.transactionHash! }]));
  const settled = settledLogs.at(-1);
  return assemble(feed, key, initial, barrierBps, posted, settled ? { paid: settled.args.redemptionPerNote!, tx: settled.transactionHash! } : undefined, redeemedLogs.map((log) => ({ holder: log.args.holder!, notes: Number(log.args.notes) / 1e18, usdc: Number(log.args.usdcAmount) / 1e6, tx: log.transactionHash! })), "chain");
}

export function feedOutcome(feed: Feed, key: ProductKey): Outcome {
  const events = feed.events.filter((e) => e.step === "fixing" || e.product === key);
  const posted = new Map(events.filter((e) => e.step === "fixing" && e.date && e.level).map((e) => [Number(e.date), { level: BigInt(String(e.level)), tx: txHash(e) as Hex }]));
  const settle = events.find((e) => e.step === "settle" && e.paid);
  const paid = settle ? BigInt(String(settle.paid)) : undefined;
  const redemptions = events
    .filter((e) => e.step === "redeem" && e.agent && String(e.ok) !== "false")
    .map((e) => {
      const notes = Number(String(e.reason ?? "").match(/redeemed ([\d.]+) notes/)?.[1] ?? 0);
      return { holder: getAddress(feed.agents[e.agent!].account), notes, usdc: paid !== undefined ? (notes * Number(paid)) / 1e6 : 0, tx: txHash(e) as Hex };
    });
  return assemble(feed, key, BigInt(feed.initialLevel), BARRIERS[key]?.bps, posted, settle && paid !== undefined ? { paid, tx: txHash(settle) as Hex } : undefined, redemptions, "feed");
}

function assemble(
  feed: Feed,
  key: ProductKey,
  initial: bigint,
  barrierBps: bigint | undefined,
  posted: Map<number, { level: bigint; tx: Hex }>,
  settled: { paid: bigint; tx: Hex } | undefined,
  redeemed: Omit<Redemption, "ens">[],
  source: Outcome["source"],
): Outcome {
  const dates = [...new Set(feed.products[key].observationDates.map(Number))].sort((a, b) => a - b);
  const barrier = BARRIERS[key];
  const fixings = dates.filter((d) => posted.has(d)).map((date) => ({ date, ratio: Number(posted.get(date)!.level) / Number(initial), tx: posted.get(date)!.tx, ratioBps: (posted.get(date)!.level * 10_000n) / initial }));
  const index = barrier && barrierBps !== undefined ? fixings.findIndex((f) => barrier.hit(f.ratioBps, barrierBps)) : -1;
  const ens = new Map(Object.values(feed.agents).map((a) => [getAddress(a.account), a.ens]));
  return {
    fixings: fixings.map(({ date, ratio, tx }) => ({ date, ratio, tx })),
    event: barrier && barrierBps !== undefined && index >= 0 ? { label: barrier.label, ratio: fixings[index].ratio, index, barrier: Number(barrierBps) / 10_000 } : undefined,
    final: dates.length && fixings.length === dates.length ? fixings.at(-1)!.ratio : undefined,
    paid: settled ? Number(settled.paid) / 1e6 : undefined,
    settleTx: settled?.tx,
    redemptions: redeemed.map((r) => ({ ...r, ens: ens.get(getAddress(r.holder)) })),
    source,
  };
}
