import { parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { client } from "./chain";
import type { FeedSecondary } from "./feed";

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
export type SecondaryState = { pools: PoolView[]; swaps: SwapView[] };

export function reserves(sqrtPriceX96: bigint, liquidity: bigint, noteIsToken0: boolean) {
  const sqrt = Number(sqrtPriceX96) / 2 ** 96;
  const l = Number(liquidity);
  const [noteRaw, usdcRaw] = noteIsToken0 ? [l / sqrt, l * sqrt] : [l * sqrt, l / sqrt];
  const notes = noteRaw / 1e18;
  const usdc = usdcRaw / 1e6;
  return { notes, usdc, price: usdc / notes };
}

export async function readSecondary(secondary: FeedSecondary): Promise<SecondaryState> {
  const entries = Object.entries(secondary.pools);
  const pools = await Promise.all(
    entries.map(async ([key, p]) => {
      const [slot0, liquidity] = await Promise.all([
        client.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getSlot0", args: [p.poolId as Hex] }),
        client.readContract({ address: STATE_VIEW, abi: stateViewAbi, functionName: "getLiquidity", args: [p.poolId as Hex] }),
      ]);
      const r = reserves(slot0[0], liquidity, BigInt(p.note) < BigInt(USDC));
      return { key, poolId: p.poolId as Hex, price: r.price, ask: r.price / POOL_FEE, notes: r.notes, usdc: r.usdc };
    }),
  );
  const fromBlock = BigInt(secondary.fromBlock);
  const [swapLogs, boughtLogs] = await Promise.all([
    client.getLogs({ address: POOL_MANAGER, event: swapEvent, args: { id: entries.map(([, p]) => p.poolId as Hex) }, fromBlock, toBlock: "latest" }),
    secondary.poolBuyer ? client.getLogs({ address: secondary.poolBuyer as Address, event: boughtEvent, fromBlock, toBlock: "latest" }) : Promise.resolve([]),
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
  return { pools, swaps: swaps.map((s) => ({ ...s, time: time.get(s.block) })).reverse() };
}
