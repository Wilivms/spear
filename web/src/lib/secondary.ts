import { parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { client } from "./chain";
import { txHash, type FeedEvent, type FeedSecondary } from "./feed";
import { readLogs } from "./logs";

export const STATE_VIEW = "0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c" as Address;
export const POOL_MANAGER = "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543" as Address;
export const USDC = "0x240b0316df57887dbbe58b586508b19e633a14aa" as Address;
export const POOL_FEE = 0.997;

const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128)",
]);
const swapEvent = parseAbiItem("event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)");
const boughtEvent = parseAbiItem("event Bought(address indexed buyer, address indexed note, uint256 notes, uint256 usdcPaid)");

export type PoolView = { key: string; poolId: Hex; price: number; ask: number; notes: number; usdc: number };
export type SwapView = { key: string; tx: Hex; block: bigint; time?: number; notes: number; usdc: number; side: "buy" | "sell"; buyer?: Address };
export type SecondaryState = { pools: PoolView[]; swaps: SwapView[]; source: "chain" | "feed" };

export function reserves(sqrtPriceX96: bigint, liquidity: bigint, noteIsToken0: boolean) {
  const sqrt = Number(sqrtPriceX96) / 2 ** 96;
  const l = Number(liquidity);
  const [noteRaw, usdcRaw] = noteIsToken0 ? [l / sqrt, l * sqrt] : [l * sqrt, l / sqrt];
  const notes = noteRaw / 1e18;
  const usdc = usdcRaw / 1e6;
  return { notes, usdc, price: usdc / notes };
}

export async function readSecondary(secondary: FeedSecondary, events: FeedEvent[] = [], accounts: Record<string, string> = {}): Promise<SecondaryState> {
  const [pools, swaps] = await Promise.all([readPools(secondary).catch(() => [] as PoolView[]), readSwaps(secondary).catch(() => undefined)]);
  if (!pools.length && !swaps) throw new Error("Sepolia unreachable");
  return swaps ? { pools, swaps, source: "chain" } : { pools, swaps: feedSwaps(secondary, events, accounts), source: "feed" };
}

async function readPools(secondary: FeedSecondary): Promise<PoolView[]> {
  const entries = Object.entries(secondary.pools);
  return Promise.all(
    entries.map(async ([key, p]) => {
      const [slot0, liquidity] = await Promise.all([
        client.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getSlot0", args: [p.poolId as Hex] }),
        client.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getLiquidity", args: [p.poolId as Hex] }),
      ]);
      const r = reserves(slot0[0], liquidity, BigInt(p.note) < BigInt(USDC));
      return { key, poolId: p.poolId as Hex, price: r.price, ask: r.price / POOL_FEE, notes: r.notes, usdc: r.usdc };
    }),
  );
}

async function readSwaps(secondary: FeedSecondary): Promise<SwapView[]> {
  const entries = Object.entries(secondary.pools);
  const fromBlock = BigInt(secondary.fromBlock);
  const [swapLogs, boughtLogs] = await Promise.all([
    readLogs(fromBlock, (c, from, to) => c.getLogs({ address: POOL_MANAGER, event: swapEvent, args: { id: entries.map(([, p]) => p.poolId as Hex) }, fromBlock: from, toBlock: to })),
    secondary.poolBuyer ? readLogs(fromBlock, (c, from, to) => c.getLogs({ address: secondary.poolBuyer as Address, event: boughtEvent, fromBlock: from, toBlock: to })) : Promise.resolve([]),
  ]);
  const byTx = new Map(boughtLogs.map((l) => [l.transactionHash, l.args.buyer as Address]));
  const swaps = swapLogs.map((l) => {
    const [key, p] = entries.find(([, pool]) => pool.poolId.toLowerCase() === l.args.id!.toLowerCase())!;
    const noteIsToken0 = BigInt(p.note) < BigInt(USDC);
    const noteDelta = Number(noteIsToken0 ? l.args.amount0! : l.args.amount1!) / 1e18;
    const usdcDelta = Number(noteIsToken0 ? l.args.amount1! : l.args.amount0!) / 1e6;
    return { key, tx: l.transactionHash, block: l.blockNumber, notes: Math.abs(noteDelta), usdc: Math.abs(usdcDelta), side: noteDelta > 0 ? ("buy" as const) : ("sell" as const), buyer: byTx.get(l.transactionHash) };
  });
  const blocks = await Promise.all([...new Set(swaps.map((s) => s.block))].map((n) => client.getBlock({ blockNumber: n })));
  const time = new Map(blocks.map((b) => [b.number, Number(b.timestamp)]));
  return swaps.map((s) => ({ ...s, time: time.get(s.block) })).reverse();
}

export function feedSwaps(secondary: FeedSecondary, events: FeedEvent[], accounts: Record<string, string>): SwapView[] {
  return events
    .filter((e) => e.step === "secondary-buy" && e.product && secondary.pools[e.product] && txHash(e))
    .map((e) => {
      const [, notes, usdc] = String(e.reason ?? "").match(/bought ([\d.]+) .+? for ([\d.]+) USDC/) ?? [];
      return { key: e.product!, tx: txHash(e) as Hex, block: 0n, time: Math.floor(Date.parse(e.ts) / 1000), notes: Number(notes ?? 0), usdc: Number(usdc ?? 0), side: "buy" as const, buyer: accounts[e.agent ?? ""] as Address | undefined };
    })
    .filter((s) => s.notes > 0)
    .reverse();
}
