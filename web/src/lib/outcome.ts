import { getAddress, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { client } from "./chain";
import type { Feed, ProductKey } from "./feed";

const fixingEvent = parseAbiItem("event FixingRecorded(uint64 indexed date, uint256 level)");
const settledEvent = parseAbiItem("event Settled(uint256 fullPayoffPerNote, uint256 redemptionPerNote)");
const redeemedEvent = parseAbiItem("event Redeemed(address indexed holder, uint256 notes, uint256 usdcAmount)");
const payoffAbi = parseAbi(["function initialLevel() view returns (uint256)", "function knockOutBps() view returns (uint256)", "function barrierBps() view returns (uint256)"]);

const BARRIERS: Partial<Record<ProductKey, { label: string; getter: "knockOutBps" | "barrierBps"; hit: (ratioBps: bigint, barrier: bigint) => boolean }>> = {
  fin: { label: "knocked out", getter: "knockOutBps", hit: (r, b) => r >= b },
  kirc: { label: "knocked in", getter: "barrierBps", hit: (r, b) => r <= b },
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
};

export async function readOutcome(feed: Feed, key: ProductKey): Promise<Outcome> {
  const product = feed.products[key];
  const note = getAddress(product.note);
  const payoff = getAddress(product.payoff);
  const start = BigInt(product.auctionStartBlock ?? 0);
  const fromBlock = start > LOOKBACK_BLOCKS ? start - LOOKBACK_BLOCKS : 0n;
  const dates = [...new Set(product.observationDates.map(Number))].sort((a, b) => a - b);
  const barrier = BARRIERS[key];
  const [initial, barrierBps, fixingLogs, settledLogs, redeemedLogs] = await Promise.all([
    client.readContract({ address: payoff, abi: payoffAbi, functionName: "initialLevel" }),
    barrier ? client.readContract({ address: payoff, abi: payoffAbi, functionName: barrier.getter }) : Promise.resolve(undefined),
    client.getLogs({ address: getAddress(feed.oracle), event: fixingEvent, fromBlock }),
    client.getLogs({ address: note, event: settledEvent, fromBlock }),
    client.getLogs({ address: note, event: redeemedEvent, fromBlock }),
  ]);
  const posted = new Map(fixingLogs.map((log) => [Number(log.args.date), { level: log.args.level!, tx: log.transactionHash! }]));
  const fixings = dates.filter((d) => posted.has(d)).map((date) => ({ date, ratio: Number(posted.get(date)!.level) / Number(initial), tx: posted.get(date)!.tx, ratioBps: (posted.get(date)!.level * 10_000n) / initial }));
  const index = barrier && barrierBps !== undefined ? fixings.findIndex((f) => barrier.hit(f.ratioBps, barrierBps)) : -1;
  const settled = settledLogs.at(-1);
  const ens = new Map(Object.values(feed.agents).map((a) => [getAddress(a.account), a.ens]));
  return {
    fixings: fixings.map(({ date, ratio, tx }) => ({ date, ratio, tx })),
    event: barrier && barrierBps !== undefined && index >= 0 ? { label: barrier.label, ratio: fixings[index].ratio, index, barrier: Number(barrierBps) / 10_000 } : undefined,
    final: dates.length && fixings.length === dates.length ? fixings.at(-1)!.ratio : undefined,
    paid: settled ? Number(settled.args.redemptionPerNote) / 1e6 : undefined,
    settleTx: settled?.transactionHash ?? undefined,
    redemptions: redeemedLogs.map((log) => ({
      holder: log.args.holder!,
      ens: ens.get(getAddress(log.args.holder!)),
      notes: Number(log.args.notes) / 1e18,
      usdc: Number(log.args.usdcAmount) / 1e6,
      tx: log.transactionHash!,
    })),
  };
}
