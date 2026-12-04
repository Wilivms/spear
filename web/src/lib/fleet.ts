import { parseAbiItem, type Address, type Hex } from "viem";
import { client } from "./chain";
import { PLAIN, locate, readText } from "./live";
import type { Feed } from "./feed";

export const FLEET = ["alpha.spear.eth", "beta.spear.eth", "rogue.spear.eth"];
const STATUS_KEY = "agent-status";
const textUpdated = parseAbiItem("event TextUpdated(uint256 indexed part, string indexed keyHash, string key, string value)");
const LOOKBACK_BLOCKS = 600n;
const CHUNK = 20_000n;

export type StatusKind = "accepted" | "refused" | "abstained" | "other";
export type StatusEntry = { text: string; kind: StatusKind; product: string; reason: string; block: bigint; time?: number; tx?: Hex };
export type FleetMember = { name: string; resolver?: Address; current: string; history: StatusEntry[]; error?: string };

const usdc = (raw: string) => `${(Number(raw) / 1e6).toLocaleString("en-US")} USDC`;

export function humanize(reason: string): string {
  const hook = reason.match(/^hook: (\w+)\(([^)]*)\)$/);
  if (!hook) return reason;
  const [, name, rawArgs] = hook;
  const args = rawArgs.split(",").map((a) => a.trim());
  if (name === "RiskClassTooHigh") return `refused by the hook (${name}): product risk class ${args[0]}, mandate allows up to ${args[1]}`;
  if (name === "NotionalCapExceeded") return `refused by the hook (${name}): ${usdc(args[0])} bid, mandate cap ${usdc(args[1])}`;
  return `refused by the hook (${name}): ${PLAIN[name] ?? "see the hook"}`;
}

export function classify(text: string): Pick<StatusEntry, "kind" | "product" | "reason"> {
  const abstained = text.match(/^abstained on (.+?): (.+)$/);
  if (abstained) return { kind: "abstained", product: abstained[1], reason: abstained[2] };
  const bid = text.match(/^bid .+? on (.+?), (accepted|rejected: (.+))$/);
  if (bid) return bid[2] === "accepted" ? { kind: "accepted", product: bid[1], reason: "" } : { kind: "refused", product: bid[1], reason: humanize(bid[3]) };
  return { kind: "other", product: "", reason: "" };
}

export function fleetNames(feed?: Feed | null): string[] {
  const names = feed ? Object.values(feed.agents).map((a) => a.ens).filter(Boolean) : [];
  return names.length ? names : FLEET;
}

export function fleetFromBlock(feed?: Feed | null, head?: bigint): bigint {
  const starts = feed ? Object.values(feed.products).map((p) => p.auctionStartBlock).filter((b): b is number => typeof b === "number" && b > 0) : [];
  if (starts.length) {
    const start = BigInt(Math.min(...starts));
    return start > LOOKBACK_BLOCKS ? start - LOOKBACK_BLOCKS : 0n;
  }
  return head && head > CHUNK ? head - CHUNK : 0n;
}

const times = new Map<bigint, number>();

async function blockTime(block: bigint) {
  if (!times.has(block)) times.set(block, Number((await client.getBlock({ blockNumber: block })).timestamp));
  return times.get(block)!;
}

export async function statusLogs(resolver: Address, fromBlock: bigint, toBlock: bigint): Promise<StatusEntry[]> {
  const entries: StatusEntry[] = [];
  for (let from = fromBlock; from <= toBlock; from += CHUNK) {
    const to = from + CHUNK - 1n < toBlock ? from + CHUNK - 1n : toBlock;
    const logs = await client.getLogs({ address: resolver, event: textUpdated, args: { keyHash: STATUS_KEY }, fromBlock: from, toBlock: to });
    for (const log of logs) {
      if (log.args.key !== STATUS_KEY) continue;
      const text = log.args.value ?? "";
      entries.push({ text, ...classify(text), block: log.blockNumber!, tx: log.transactionHash! });
    }
  }
  await Promise.all(entries.map(async (e) => (e.time = await blockTime(e.block).catch(() => undefined))));
  return entries;
}

export async function locateFleet(names: string[]) {
  return Promise.all(names.map(async (name) => ({ name, resolver: (await locate(name).catch(() => undefined))?.resolver })));
}

export async function currentStatus(resolver: Address, name: string) {
  return readText(resolver, name, STATUS_KEY);
}
