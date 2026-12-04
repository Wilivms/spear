import { decodeAbiParameters, decodeErrorResult, encodeFunctionData, parseAbi, parseAbiParameters, type Abi, type Address, type Hex } from "viem";
import { SEPOLIA, artifactAbi, publicClient } from "../../scripts/lib/env.js";
import { MANDATE_KEY, decodeMandate, dnsEncode, nodeOf, profileAbi, registryAbi, resolverAbi } from "../../scripts/lib/ens.js";

const errorsOnly = (abi: any[]) => abi.filter((item) => item.type === "error");

export const auctionAbi = [
  ...artifactAbi("IContinuousClearingAuction"),
  ...errorsOnly(artifactAbi("ValidationHookLib")),
] as Abi;
export const hookAbi = artifactAbi("SpearValidationHook") as Abi;
export const oracleAbi = parseAbi([
  "function lastLevel() view returns (uint256)",
  "function fixingsAt(uint64[] dates) view returns (uint256[])",
]);
export const permit2Abi = parseAbi(["function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)"]);
export const erc20Abi = parseAbi(["function allowance(address owner, address spender) view returns (uint256)", "function balanceOf(address) view returns (uint256)"]);

const DECODE_ABI = [...errorsOnly(auctionAbi as any[]), ...errorsOnly(hookAbi as any[])] as Abi;

export function explainRevert(data: Hex | undefined, depth = 0): string {
  if (!data || data === "0x") return "reverted without reason";
  try {
    const decoded = decodeErrorResult({ abi: DECODE_ABI, data });
    const args = (decoded.args ?? []) as unknown[];
    if (decoded.errorName === "ValidationHookCallFailed" && depth < 2) return `hook: ${explainRevert(args[0] as Hex, depth + 1)}`;
    const shown = args.map((a) => (typeof a === "bigint" ? a.toString() : String(a)));
    return shown.length ? `${decoded.errorName}(${shown.join(", ")})` : decoded.errorName;
  } catch {
    return `unknown revert ${data.slice(0, 10)}`;
  }
}

export function revertData(error: unknown): Hex | undefined {
  let current: any = error;
  while (current) {
    if (typeof current.data === "string" && current.data.startsWith("0x")) return current.data as Hex;
    if (current.data?.data) return current.data.data as Hex;
    current = current.cause;
  }
  return undefined;
}

export type Mandate = { maxNotional: bigint; maxRiskClass: number; expiry: bigint };

export async function readMandate(label: string): Promise<Mandate | undefined> {
  const resolver = await publicClient.readContract({ address: SEPOLIA.ethRegistry, abi: registryAbi, functionName: "getResolver", args: [label] });
  const raw = await publicClient.readContract({
    address: resolver,
    abi: resolverAbi,
    functionName: "resolve",
    args: [dnsEncode(label), encodeFunctionData({ abi: profileAbi, functionName: "data", args: [nodeOf(label), MANDATE_KEY] })],
  });
  return decodeMandate(decodeAbiParameters(parseAbiParameters("bytes"), raw)[0]);
}

export async function auctionState(auction: Address) {
  const read = (functionName: string) => publicClient.readContract({ address: auction, abi: auctionAbi, functionName } as any) as Promise<any>;
  const [clearingPrice, floorPrice, tickSpacing, startBlock, endBlock, block] = await Promise.all([
    read("clearingPrice"),
    read("floorPrice"),
    read("tickSpacing"),
    read("startBlock"),
    read("endBlock"),
    publicClient.getBlockNumber(),
  ]);
  return {
    clearingPrice: clearingPrice as bigint,
    floorPrice: floorPrice as bigint,
    tickSpacing: tickSpacing as bigint,
    startBlock: BigInt(startBlock),
    endBlock: BigInt(endBlock),
    block,
  };
}
