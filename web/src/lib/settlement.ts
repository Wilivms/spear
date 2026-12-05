import { getAddress, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { client } from "./chain";
import type { FeedProduct } from "./feed";
import { readLogs } from "./logs";

const noteAbi = parseAbi(["function settled() view returns (bool)", "function redemptionPerNote() view returns (uint256)", "function maturity() view returns (uint64)"]);
const settledEvent = parseAbiItem("event Settled(uint256 fullPayoffPerNote, uint256 redemptionPerNote)");
const redeemedEvent = parseAbiItem("event Redeemed(address indexed holder, uint256 notes, uint256 usdcAmount)");

export type NoteRedemption = { holder: Address; notes: number; usdc: number; tx: Hex };
export type NoteSettlement = { key: string; settled: boolean; maturity: number; paid?: number; settleTx?: Hex; redemptions: NoteRedemption[]; logsFailed?: boolean };

export async function readSettlement(product: FeedProduct): Promise<NoteSettlement> {
  const note = getAddress(product.note);
  const [settled, redemption, maturity] = await Promise.all([
    client.readContract({ address: note, abi: noteAbi, functionName: "settled" }),
    client.readContract({ address: note, abi: noteAbi, functionName: "redemptionPerNote" }),
    client.readContract({ address: note, abi: noteAbi, functionName: "maturity" }),
  ]);
  const base = { key: product.key, settled, maturity: Number(maturity), redemptions: [] as NoteRedemption[] };
  if (!settled) return base;
  const fromBlock = BigInt(product.auctionEndBlock ?? product.auctionStartBlock ?? 0);
  try {
    const [settledLogs, redeemedLogs] = await Promise.all([
      readLogs(fromBlock, (c, from, to) => c.getLogs({ address: note, event: settledEvent, fromBlock: from, toBlock: to })),
      readLogs(fromBlock, (c, from, to) => c.getLogs({ address: note, event: redeemedEvent, fromBlock: from, toBlock: to })),
    ]);
    return {
      ...base,
      paid: Number(redemption) / 1e6,
      settleTx: settledLogs.at(-1)?.transactionHash ?? undefined,
      redemptions: redeemedLogs.map((l) => ({ holder: l.args.holder!, notes: Number(l.args.notes) / 1e18, usdc: Number(l.args.usdcAmount) / 1e6, tx: l.transactionHash! })),
    };
  } catch {
    return { ...base, paid: Number(redemption) / 1e6, logsFailed: true };
  }
}
