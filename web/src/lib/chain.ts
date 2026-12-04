import { createPublicClient, fallback, http, parseAbi, type Address } from "viem";
import { sepolia } from "viem/chains";

export const client = createPublicClient({
  chain: sepolia,
  transport: fallback(
    (process.env.SPEAR_RPC_URL ? [process.env.SPEAR_RPC_URL] : ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.rpc.thirdweb.com", "https://sepolia.gateway.tenderly.co"]).map((url) => http(url, { timeout: 8_000, retryCount: 1 })),
  ),
  batch: { multicall: true },
});

const auctionAbi = parseAbi([
  "function clearingPrice() view returns (uint256)",
  "function currencyRaised() view returns (uint256)",
  "function isGraduated() view returns (bool)",
  "function startBlock() view returns (uint64)",
  "function endBlock() view returns (uint64)",
  "function nextBidId() view returns (uint256)",
]);

const noteAbi = parseAbi([
  "function settled() view returns (bool)",
  "function redemptionPerNote() view returns (uint256)",
  "function escrow() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
]);

const Q96 = 1n << 96n;
export const q96ToUsdc = (price: bigint) => Number((price * 10n ** 18n * 1_000_000n) / Q96) / 1e12;

export type AuctionLive = {
  block: bigint;
  clearing: number;
  raised: number;
  graduated: boolean;
  startBlock: bigint;
  endBlock: bigint;
  bids: number;
  settled: boolean;
  redemption: number;
  escrow: number;
};

export async function readAuction(auction: Address, note: Address): Promise<AuctionLive> {
  const [block, clearing, raised, graduated, startBlock, endBlock, bids, settled, redemption, escrow] = await Promise.all([
    client.getBlockNumber(),
    client.readContract({ address: auction, abi: auctionAbi, functionName: "clearingPrice" }),
    client.readContract({ address: auction, abi: auctionAbi, functionName: "currencyRaised" }),
    client.readContract({ address: auction, abi: auctionAbi, functionName: "isGraduated" }),
    client.readContract({ address: auction, abi: auctionAbi, functionName: "startBlock" }),
    client.readContract({ address: auction, abi: auctionAbi, functionName: "endBlock" }),
    client.readContract({ address: auction, abi: auctionAbi, functionName: "nextBidId" }),
    client.readContract({ address: note, abi: noteAbi, functionName: "settled" }),
    client.readContract({ address: note, abi: noteAbi, functionName: "redemptionPerNote" }),
    client.readContract({ address: note, abi: noteAbi, functionName: "escrow" }),
  ]);
  return {
    block,
    clearing: q96ToUsdc(clearing),
    raised: Number(raised) / 1e6,
    graduated,
    startBlock: BigInt(startBlock),
    endBlock: BigInt(endBlock),
    bids: Number(bids),
    settled,
    redemption: Number(redemption) / 1e6,
    escrow: Number(escrow) / 1e6,
  };
}

export function auctionPhase(live: AuctionLive | undefined, failed = false) {
  if (!live) return failed ? "could not read Sepolia, retrying" : "reading chain";
  if (live.settled) return `settled, ${live.redemption.toFixed(2)} USDC per note`;
  if (live.block < live.startBlock) return `opens in ${Number(live.startBlock - live.block)} blocks`;
  if (live.block < live.endBlock) return `live, ${Number(live.endBlock - live.block)} blocks left`;
  return "auction closed, awaiting maturity";
}
