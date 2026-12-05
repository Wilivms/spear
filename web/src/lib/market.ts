import { BaseError, ContractFunctionRevertedError, parseAbi, type Address, type Hex } from "viem";
import { client } from "./chain";
import type { Wallet } from "./live";

export const marketOracleAbi = parseAbi([
  "function observationDates() view returns (uint64[])",
  "function fixing(uint64 date) view returns ((uint256 level, uint80 roundId, uint64 updatedAt, uint64 fixedAt, address fixer))",
  "function initialLevel() view returns (uint256)",
  "function strikeRound() view returns (uint80)",
  "function maxStaleness() view returns (uint64)",
  "function feed() view returns (address)",
  "function fix(uint256 index) returns (uint256)",
  "function fixAtRound(uint256 index, uint80 roundId) returns (uint256)",
  "error TooEarly(uint64 date)",
  "error AlreadyFixed(uint64 date)",
  "error StalePrice(uint64 date, uint64 updatedAt)",
  "error NoRoundBefore(uint64 date)",
  "error NotInForce(uint64 date, uint80 roundId)",
  "error UnknownIndex(uint256 index)",
  "error BadPrice(int256 answer)",
]);

export const aggregatorAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80 roundId) view returns (uint80, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

export type MarketFixing = { index: number; date: number; level?: number; roundId?: bigint; updatedAt?: number; fixedAt?: number; fixer?: Address };
export type MarketState = { now: number; initial: number; priceFeed: Address; latest: { price: number; roundId: bigint; updatedAt: number }; fixings: MarketFixing[] };

const PLAIN: Record<string, string> = {
  TooEarly: "the fixing date has not passed yet",
  AlreadyFixed: "this fixing is already recorded and cannot be rewritten",
  StalePrice: "the Chainlink price in force at the date is older than the staleness limit",
  NoRoundBefore: "the round in force at the date is too far back to scan, retrying with an explicit round",
  NotInForce: "that round was not the one in force at the date",
};

export async function readMarket(oracle: Address): Promise<MarketState> {
  const [dates, initial, priceFeed, block] = await Promise.all([
    client.readContract({ address: oracle, abi: marketOracleAbi, functionName: "observationDates" }),
    client.readContract({ address: oracle, abi: marketOracleAbi, functionName: "initialLevel" }),
    client.readContract({ address: oracle, abi: marketOracleAbi, functionName: "feed" }),
    client.getBlock(),
  ]);
  const [latest, records] = await Promise.all([
    client.readContract({ address: priceFeed, abi: aggregatorAbi, functionName: "latestRoundData" }),
    Promise.all(dates.map((date) => client.readContract({ address: oracle, abi: marketOracleAbi, functionName: "fixing", args: [date] }))),
  ]);
  return {
    now: Number(block.timestamp),
    initial: Number(initial) / 1e8,
    priceFeed,
    latest: { price: Number(latest[1]) / 1e8, roundId: latest[0], updatedAt: Number(latest[3]) },
    fixings: dates.map((date, index) => {
      const r = records[index];
      return r.level === 0n
        ? { index, date: Number(date) }
        : { index, date: Number(date), level: Number(r.level) / 1e8, roundId: r.roundId, updatedAt: Number(r.updatedAt), fixedAt: Number(r.fixedAt), fixer: r.fixer };
    }),
  };
}

export async function roundInForce(priceFeed: Address, date: number, floor: bigint): Promise<bigint> {
  const updatedAt = async (id: bigint) => Number((await client.readContract({ address: priceFeed, abi: aggregatorAbi, functionName: "getRoundData", args: [id] }))[3]);
  let [high] = await client.readContract({ address: priceFeed, abi: aggregatorAbi, functionName: "latestRoundData" });
  if ((await updatedAt(high)) <= date) return high;
  let low = floor;
  while (high - low > 1n) {
    const mid = (low + high) / 2n;
    if ((await updatedAt(mid)) <= date) low = mid;
    else high = mid;
  }
  return low;
}

export function explainFix(error: unknown): string {
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = reverted?.data?.errorName;
    if (name) return `${name}: ${PLAIN[name] ?? "see the oracle contract"}`;
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

export async function triggerFixing(wallet: Wallet, account: Address, oracle: Address, index: number, date: number): Promise<{ hash: Hex; status: string; via: string }> {
  try {
    const { request } = await client.simulateContract({ account, address: oracle, abi: marketOracleAbi, functionName: "fix", args: [BigInt(index)] });
    const hash = await wallet.writeContract(request);
    const receipt = await client.waitForTransactionReceipt({ hash });
    return { hash, status: receipt.status, via: "fix" };
  } catch (error) {
    if (!explainFix(error).startsWith("NoRoundBefore")) throw error;
    const strike = await client.readContract({ address: oracle, abi: marketOracleAbi, functionName: "strikeRound" });
    const priceFeed = await client.readContract({ address: oracle, abi: marketOracleAbi, functionName: "feed" });
    const round = await roundInForce(priceFeed, date, strike);
    const { request } = await client.simulateContract({ account, address: oracle, abi: marketOracleAbi, functionName: "fixAtRound", args: [BigInt(index), round] });
    const hash = await wallet.writeContract(request);
    const receipt = await client.waitForTransactionReceipt({ hash });
    return { hash, status: receipt.status, via: `fixAtRound(${index}, ${round})` };
  }
}
