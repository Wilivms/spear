import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { client } from "./chain";

export const LOG_CHUNK = 45_000n;

const reader = (url: string) => createPublicClient({ chain: sepolia, transport: http(url, { timeout: 10_000, retryCount: 1 }) });
export type LogReader = ReturnType<typeof reader>;

const tenderly = reader(process.env.NEXT_PUBLIC_SPEAR_LOGS_ARCHIVE_URL || "https://sepolia.gateway.tenderly.co");
const chunked = reader(process.env.NEXT_PUBLIC_SPEAR_LOGS_CHUNKED_URL || "https://ethereum-sepolia-rpc.publicnode.com");

export function ranges(fromBlock: bigint, toBlock: bigint, step = LOG_CHUNK): [bigint, bigint][] {
  const out: [bigint, bigint][] = [];
  for (let from = fromBlock; from <= toBlock; from += step) out.push([from, from + step - 1n < toBlock ? from + step - 1n : toBlock]);
  return out;
}

export async function readLogs<T>(fromBlock: bigint, read: (c: LogReader, from: bigint, to: bigint) => Promise<T[]>): Promise<T[]> {
  const head = await client.getBlockNumber();
  try {
    return await read(tenderly, fromBlock, head);
  } catch {
    const parts = await Promise.all(ranges(fromBlock, head).map(([from, to]) => read(chunked, from, to)));
    return parts.flat();
  }
}
