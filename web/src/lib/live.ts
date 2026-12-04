import {
  BaseError,
  ContractFunctionRevertedError,
  concat,
  createWalletClient,
  custom,
  decodeAbiParameters,
  decodeErrorResult,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  stringToBytes,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { client, q96ToUsdc } from "./chain";
import type { Feed } from "./feed";

export const ETH_REGISTRY = getAddress("0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4");
export const BLOX_FACTORY = getAddress("0xd0b7fb73518a6f02a06213c909ecb9f410c48da8");
export const USDC = getAddress("0x240b0316df57887dbbe58b586508b19e633a14aa");
export const PERMIT2 = getAddress("0x000000000022D473030F116dDEE9F6B43aC78BA3");
export const ERC8004_REGISTRY = getAddress("0x8004A818BFB912233c491871b3d84c89A494BD9e");
export const BLOCK_SECONDS = 12;
const Q96 = 1n << 96n;
const MAX_UINT160 = (1n << 160n) - 1n;

export const hookAbi = parseAbi([
  "function fleetLabel() view returns (string)",
  "function riskClass() view returns (uint8)",
  "function notionalOf(address) view returns (uint256)",
  "event BidValidated(address indexed account, string label, uint128 amount, uint256 cumulativeNotional)",
  "error AuctionAlreadyBound()",
  "error NotDeployer()",
  "error NotAuction()",
  "error SenderMustBeOwner()",
  "error NotBloxchainAccount()",
  "error MissingEnsLabel()",
  "error NoFleetRegistry()",
  "error EnsNameMismatch()",
  "error PrincipalMismatch()",
  "error NoMandate()",
  "error MandateExpired(uint64 expiry)",
  "error RiskClassTooHigh(uint8 productRiskClass, uint8 maxRiskClass)",
  "error NotionalCapExceeded(uint256 requested, uint256 maxNotional)",
]);

export const auctionAbi = parseAbi([
  "function clearingPrice() view returns (uint256)",
  "function floorPrice() view returns (uint256)",
  "function tickSpacing() view returns (uint256)",
  "function currencyRaised() view returns (uint256)",
  "function sumCurrencyDemandAboveClearingQ96() view returns (uint256)",
  "function totalSupply() view returns (uint128)",
  "function isGraduated() view returns (bool)",
  "function startBlock() view returns (uint64)",
  "function endBlock() view returns (uint64)",
  "function nextBidId() view returns (uint256)",
  "function validationHook() view returns (address)",
  "function submitBid(uint256 maxPrice, uint128 amount, address owner, bytes hookData) payable returns (uint256)",
  "error ValidationHookCallFailed(bytes reason)",
  "error BidMustBeAboveClearingPrice()",
  "error AuctionNotStarted()",
  "error AuctionIsOver()",
  "error AuctionSoldOut()",
  "error BidAmountTooSmall()",
  "error InvalidBidPriceTooHigh(uint256 maxPriceQ96, uint256 maxBidPriceQ96)",
  "error InvalidBidUnableToClear()",
  "error TickPriceNotAtBoundary()",
]);

const usdcAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "error TransferFromFailed()",
]);

const permit2Abi = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "error AllowanceExpired(uint256 deadline)",
  "error InsufficientAllowance(uint256 amount)",
]);

const registryAbi = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function getOwner(uint256 anyId) view returns (address)",
]);

const resolverAbi = parseAbi(["function resolve(bytes name, bytes data) view returns (bytes)"]);

const profileAbi = parseAbi([
  "function addr(bytes32 node) view returns (address)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
]);

const bloxAbi = parseAbi(["function isClone(address) view returns (bool)", "function owner() view returns (address)"]);
const erc8004Abi = parseAbi(["function ownerOf(uint256 agentId) view returns (address)"]);

export const PLAIN: Record<string, string> = {
  NotBloxchainAccount: "only governed agents may bid: this wallet is not a Bloxchain account",
  SenderMustBeOwner: "the bidder must bid for itself",
  MissingEnsLabel: "a bid must carry the agent's ENS name",
  NoFleetRegistry: "the agent fleet is not registered in ENS",
  EnsNameMismatch: "this ENS name does not point to the bidding account",
  PrincipalMismatch: "the ENS name and the account have different owners",
  NoMandate: "no mandate in ENS",
  MandateExpired: "the mandate in ENS has expired",
  RiskClassTooHigh: "the product is riskier than the mandate allows",
  NotionalCapExceeded: "the bid exceeds the notional cap of the mandate",
  BidMustBeAboveClearingPrice: "the max price must be above the current clearing price",
  AuctionNotStarted: "the auction has not started",
  AuctionIsOver: "the auction is over",
  TransferFromFailed: "Permit2 could not pull the USDC: approve first",
  InsufficientAllowance: "Permit2 allowance too low: approve first",
  AllowanceExpired: "Permit2 allowance expired: approve again",
};

export type Explained = { name: string; args?: readonly unknown[]; plain: string; fromHook: boolean };

function rawRevert(error: unknown): Hex | undefined {
  let current: any = error;
  while (current) {
    if (typeof current.data === "string" && current.data.startsWith("0x")) return current.data as Hex;
    if (typeof current.data?.data === "string") return current.data.data as Hex;
    if (typeof current.raw === "string" && current.raw.startsWith("0x")) return current.raw as Hex;
    current = current.cause;
  }
  return undefined;
}

export function explain(error: unknown): Explained {
  let name: string | undefined;
  let args: readonly unknown[] | undefined;
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    name = reverted?.data?.errorName;
    args = reverted?.data?.args;
  }
  const raw = rawRevert(error);
  if (!name && raw) {
    for (const abi of [auctionAbi, hookAbi, usdcAbi, permit2Abi]) {
      try {
        const decoded = decodeErrorResult({ abi, data: raw });
        name = decoded.errorName;
        args = decoded.args;
        break;
      } catch {}
    }
  }
  if (name === "ValidationHookCallFailed" && args?.[0]) {
    try {
      const inner = decodeErrorResult({ abi: hookAbi, data: args[0] as Hex });
      return { name: inner.errorName, args: inner.args, plain: PLAIN[inner.errorName] ?? inner.errorName, fromHook: true };
    } catch {}
  }
  const fallback = error instanceof BaseError ? error.shortMessage : String(error);
  return { name: name ?? "reverted", args, plain: (name && PLAIN[name]) ?? fallback, fromHook: false };
}

export type LiveTarget = { kind: "sandbox" | "product"; key: string; name: string; auction: Address; note: Address; hook: Address; startBlock: bigint; endBlock: bigint };

export function targets(feed: Feed): LiveTarget[] {
  const list: LiveTarget[] = [];
  const sandbox = (feed as any).sandbox;
  if (sandbox?.auction) {
    list.push({ kind: "sandbox", key: "sandbox", name: sandbox.name ?? "Sandbox auction", auction: getAddress(sandbox.auction), note: getAddress(sandbox.note), hook: getAddress(sandbox.hook), startBlock: BigInt(sandbox.auctionStartBlock), endBlock: BigInt(sandbox.auctionEndBlock) });
  }
  for (const p of Object.values(feed.products)) {
    if (!p.auction) continue;
    list.push({ kind: "product", key: p.key, name: p.name, auction: getAddress(p.auction), note: getAddress(p.note), hook: getAddress(p.hook), startBlock: BigInt(p.auctionStartBlock ?? 0), endBlock: BigInt(p.auctionEndBlock ?? 0) });
  }
  return list;
}

export function pickTarget(list: LiveTarget[], block: bigint): LiveTarget | undefined {
  return list.find((t) => block >= t.startBlock && block < t.endBlock) ?? list.find((t) => block < t.startBlock) ?? list[0];
}

export type AuctionView = {
  block: bigint;
  clearing: number;
  floor: number;
  tickUsdc: number;
  tickSpacing: bigint;
  raised: number;
  demandAbove: number;
  supplyNotes: number;
  graduated: boolean;
  startBlock: bigint;
  endBlock: bigint;
  bids: number;
  hook: Address;
  fleet: string;
  riskClass: number;
};

export async function readAuctionView(auction: Address): Promise<AuctionView> {
  const read = <T,>(functionName: string) => client.readContract({ address: auction, abi: auctionAbi, functionName } as any) as Promise<T>;
  const [block, clearing, floor, tick, raised, demand, supply, graduated, startBlock, endBlock, bids, hook] = await Promise.all([
    client.getBlockNumber(),
    read<bigint>("clearingPrice"),
    read<bigint>("floorPrice"),
    read<bigint>("tickSpacing"),
    read<bigint>("currencyRaised"),
    read<bigint>("sumCurrencyDemandAboveClearingQ96"),
    read<bigint>("totalSupply"),
    read<boolean>("isGraduated"),
    read<bigint>("startBlock"),
    read<bigint>("endBlock"),
    read<bigint>("nextBidId"),
    read<Address>("validationHook"),
  ]);
  const [fleet, riskClass] = await Promise.all([
    client.readContract({ address: hook, abi: hookAbi, functionName: "fleetLabel" }).catch(() => ""),
    client.readContract({ address: hook, abi: hookAbi, functionName: "riskClass" }).catch(() => 0),
  ]);
  return {
    block,
    clearing: q96ToUsdc(clearing),
    floor: q96ToUsdc(floor),
    tickUsdc: q96ToUsdc(tick),
    tickSpacing: tick,
    raised: Number(raised) / 1e6,
    demandAbove: Number(demand / Q96) / 1e6,
    supplyNotes: Number(supply) / 1e18,
    graduated,
    startBlock,
    endBlock,
    bids: Number(bids),
    hook,
    fleet,
    riskClass: Number(riskClass),
  };
}

export type ValidatedBid = { account: Address; ens: string; amount: number; cumulative: number; block: bigint; tx: Hex };

export async function validatedBids(hook: Address, fleet: string, fromBlock: bigint, toBlock: bigint, account?: Address): Promise<ValidatedBid[]> {
  const out: ValidatedBid[] = [];
  const step = 9_000n;
  for (let from = fromBlock; from <= toBlock; from += step + 1n) {
    const to = from + step > toBlock ? toBlock : from + step;
    const logs = await client.getLogs({
      address: hook,
      event: hookAbi[3],
      args: account ? { account } : undefined,
      fromBlock: from,
      toBlock: to,
    });
    for (const log of logs) {
      const args = log.args as { account: Address; label: string; amount: bigint; cumulativeNotional: bigint };
      out.push({
        account: args.account,
        ens: fleet ? `${args.label}.${fleet}.eth` : args.label,
        amount: Number(args.amount) / 1e6,
        cumulative: Number(args.cumulativeNotional) / 1e6,
        block: log.blockNumber!,
        tx: log.transactionHash!,
      });
    }
  }
  return out;
}

export function dnsEncode(name: string): Hex {
  return concat([
    ...name.split(".").map((label) => {
      const bytes = stringToBytes(label);
      return concat([toHex(bytes.length, { size: 1 }), toHex(bytes)]);
    }),
    "0x00",
  ]);
}

export function namehash(name: string): Hex {
  return name
    .split(".")
    .reverse()
    .reduce<Hex>((node, label) => keccak256(concat([node, keccak256(toHex(label))])), `0x${"0".repeat(64)}`);
}

export async function locate(name: string) {
  const labels = name.toLowerCase().replace(/\.eth$/, "").split(".").reverse();
  let registry: Address = ETH_REGISTRY;
  for (let i = 0; i < labels.length - 1; i++) {
    registry = await client.readContract({ address: registry, abi: registryAbi, functionName: "getSubregistry", args: [labels[i]] });
    if (registry === zeroAddress) return undefined;
  }
  const label = labels.at(-1)!;
  const [resolver, owner] = await Promise.all([
    client.readContract({ address: registry, abi: registryAbi, functionName: "getResolver", args: [label] }),
    client.readContract({ address: registry, abi: registryAbi, functionName: "getOwner", args: [BigInt(keccak256(toHex(label)))] }),
  ]);
  return resolver === zeroAddress ? undefined : { registry, resolver, owner };
}

async function record(resolver: Address, name: string, call: Hex) {
  return client.readContract({ address: resolver, abi: resolverAbi, functionName: "resolve", args: [dnsEncode(name), call] });
}

export async function readText(resolver: Address, name: string, key: string): Promise<string> {
  const raw = await record(resolver, name, encodeFunctionData({ abi: profileAbi, functionName: "text", args: [namehash(name), key] })).catch(() => undefined);
  return raw && raw.length > 2 ? decodeAbiParameters(parseAbiParameters("string"), raw)[0] : "";
}

export async function readData(resolver: Address, name: string, key: string): Promise<Hex> {
  const raw = await record(resolver, name, encodeFunctionData({ abi: profileAbi, functionName: "data", args: [namehash(name), key] })).catch(() => undefined);
  return raw && raw.length > 2 ? decodeAbiParameters(parseAbiParameters("bytes"), raw)[0] : "0x";
}

export async function readAddr(resolver: Address, name: string): Promise<Address> {
  const raw = await record(resolver, name, encodeFunctionData({ abi: profileAbi, functionName: "addr", args: [namehash(name)] })).catch(() => undefined);
  return raw && raw.length >= 66 ? decodeAbiParameters(parseAbiParameters("address"), raw)[0] : zeroAddress;
}

export function decodeMandate(raw: Hex) {
  if ((raw.length - 2) / 2 !== 96) return undefined;
  const [maxNotional, maxRiskClass, expiry] = decodeAbiParameters(parseAbiParameters("uint256, uint256, uint256"), raw);
  return { maxNotionalUsdc: Number(maxNotional) / 1e6, maxRiskClass: Number(maxRiskClass), expiry: Number(expiry) };
}

export function decodeErc7930List(raw: Hex) {
  const bytes = raw.slice(2);
  const out: { chainId: number; address: string }[] = [];
  let i = 0;
  while (i < bytes.length) {
    const chainLen = parseInt(bytes.slice(i + 8, i + 10), 16);
    const chainId = chainLen ? parseInt(bytes.slice(i + 10, i + 10 + chainLen * 2), 16) : 0;
    const addrStart = i + 10 + chainLen * 2;
    const addrLen = parseInt(bytes.slice(addrStart, addrStart + 2), 16);
    out.push({ chainId, address: addrLen ? getAddress(`0x${bytes.slice(addrStart + 2, addrStart + 2 + addrLen * 2)}`) : "native" });
    i = addrStart + 2 + addrLen * 2;
  }
  return out;
}

export function decodeAccounts(raw: Hex): Address[] {
  const body = raw.slice(2);
  return Array.from({ length: Math.floor(body.length / 64) }, (_, i) => getAddress(`0x${body.slice(i * 64 + 24, (i + 1) * 64)}`));
}

export async function bloxInfo(account: Address) {
  const [isClone, owner] = await Promise.all([
    client.readContract({ address: BLOX_FACTORY, abi: bloxAbi, functionName: "isClone", args: [account] }).catch(() => false),
    client.readContract({ address: account, abi: bloxAbi, functionName: "owner" }).catch(() => zeroAddress),
  ]);
  return { isClone, owner: owner as Address };
}

export async function erc8004Owner(agentId: bigint) {
  return client.readContract({ address: ERC8004_REGISTRY, abi: erc8004Abi, functionName: "ownerOf", args: [agentId] }).catch(() => zeroAddress);
}

type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<any> };

export function browserWallet(): Eip1193 | undefined {
  return typeof window === "undefined" ? undefined : ((window as any).ethereum as Eip1193 | undefined);
}

export async function connect() {
  const provider = browserWallet();
  if (!provider) throw new Error("No browser wallet found. Install one (MetaMask, Rabby…) to try.");
  const [account] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
  const chainId = await provider.request({ method: "eth_chainId" });
  if (Number(chainId) !== sepolia.id) {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(sepolia.id) }] });
  }
  const wallet = createWalletClient({ account: getAddress(account), chain: sepolia, transport: custom(provider) });
  return { account: getAddress(account), wallet };
}

export type Wallet = Awaited<ReturnType<typeof connect>>["wallet"];

export async function usdcState(account: Address, auction: Address) {
  const [balance, erc20Allowance, permit, block] = await Promise.all([
    client.readContract({ address: USDC, abi: usdcAbi, functionName: "balanceOf", args: [account] }),
    client.readContract({ address: USDC, abi: usdcAbi, functionName: "allowance", args: [account, PERMIT2] }),
    client.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [account, USDC, auction] }),
    client.getBlock(),
  ]);
  const now = Number(block.timestamp);
  return { balance, erc20Allowance, permitAmount: permit[0], permitLive: Number(permit[1]) > now };
}

async function sendAndWait(hash: Hex) {
  const receipt = await client.waitForTransactionReceipt({ hash });
  return { hash, status: receipt.status };
}

export async function mintUsdc(wallet: Wallet, account: Address, amount: bigint) {
  return sendAndWait(await wallet.writeContract({ address: USDC, abi: usdcAbi, functionName: "mint", args: [account, amount] }));
}

export async function approvePermit2(wallet: Wallet) {
  return sendAndWait(await wallet.writeContract({ address: USDC, abi: usdcAbi, functionName: "approve", args: [PERMIT2, maxUint256] }));
}

export async function approveAuction(wallet: Wallet, auction: Address) {
  const expiration = Number((await client.getBlock()).timestamp) + 7 * 86_400;
  return sendAndWait(await wallet.writeContract({ address: PERMIT2, abi: permit2Abi, functionName: "approve", args: [USDC, auction, MAX_UINT160, expiration] }));
}

export function bidArgs(account: Address, view: AuctionView, priceUsdc: number, amountUsdc: number, label: string) {
  const raw = (BigInt(Math.floor(priceUsdc * 1e6)) * Q96) / 10n ** 18n;
  const maxPrice = (raw / view.tickSpacing) * view.tickSpacing;
  const hookData = encodeAbiParameters(parseAbiParameters("string"), [label]);
  return [maxPrice, BigInt(Math.round(amountUsdc * 1e6)), account, hookData] as const;
}

export async function simulateBid(account: Address, auction: Address, args: ReturnType<typeof bidArgs>) {
  try {
    await client.simulateContract({ account, address: auction, abi: auctionAbi, functionName: "submitBid", args });
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, why: explain(error) };
  }
}

export async function sendBid(wallet: Wallet, auction: Address, args: ReturnType<typeof bidArgs>) {
  const hash = await wallet.writeContract({ address: auction, abi: auctionAbi, functionName: "submitBid", args, gas: 600_000n });
  return sendAndWait(hash);
}
