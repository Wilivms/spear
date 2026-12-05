import { encodeAbiParameters, maxUint256, parseAbiParameters, parseEventLogs, type Address, type Hex } from "viem";
import { readInnerOutcomes } from "@bloxchain/sdk";
import { SEPOLIA, publicClient, txUrl, type Role } from "../../scripts/lib/env.js";
import { executeAsAgent, type GovernedKey } from "../../scripts/lib/blox.js";
import { auctionAbi, auctionState, erc20Abi, explainRevert, permit2Abi, readMandate, revertData, type Mandate } from "./chain.js";
import type { AgentProfile } from "./profiles.js";

const OWNER: Role = "HUMAN_OWNER";

const Q96 = 1n << 96n;
const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT48 = (1n << 48n) - 1n;

export type Product = { key: string; auction: Address; hook: Address; riskClass: number };

export type BidPlan =
  | { action: "abstain"; reason: string }
  | { action: "bid"; maxPriceQ96: bigint; maxPriceUsdc: number; amount: bigint; ignoresMandate: boolean };

export function usdcPriceToQ96(usdcPerNote: number, tickSpacing: bigint): bigint {
  const raw = (BigInt(Math.floor(usdcPerNote * 1e6)) * Q96) / 10n ** 18n;
  return (raw / tickSpacing) * tickSpacing;
}

export function q96ToUsdc(priceQ96: bigint): number {
  return Number((priceQ96 * 10n ** 18n * 1_000_000n) / Q96) / 1e12;
}

export function planBid(params: {
  profile: AgentProfile;
  product: Product;
  fairValue: number;
  mandate?: Mandate;
  usedNotional: bigint;
  nowSeconds: number;
  auction: { clearingPrice: bigint; floorPrice: bigint; tickSpacing: bigint; startBlock: bigint; endBlock: bigint; block: bigint };
}): BidPlan {
  const { profile, product, fairValue, mandate, usedNotional, auction } = params;
  if (auction.block < auction.startBlock) return { action: "abstain", reason: `auction starts at block ${auction.startBlock}` };
  if (auction.block >= auction.endBlock) return { action: "abstain", reason: "auction is over" };

  const budget = BigInt(profile.budgetUsdc) * 1_000_000n;
  let amount = budget;
  if (profile.respectsMandate) {
    if (!mandate) return { action: "abstain", reason: "no mandate in ENS" };
    if (BigInt(params.nowSeconds) > mandate.expiry) return { action: "abstain", reason: "mandate expired" };
    if (product.riskClass > mandate.maxRiskClass) {
      return { action: "abstain", reason: `risk class ${product.riskClass} above mandate ${mandate.maxRiskClass}` };
    }
    const remaining = mandate.maxNotional > usedNotional ? mandate.maxNotional - usedNotional : 0n;
    amount = remaining < budget ? remaining : budget;
    if (amount <= 0n) return { action: "abstain", reason: "mandate notional cap used up" };
  }

  const target = fairValue * (1 - profile.marginBps / 10_000);
  const maxPriceQ96 = usdcPriceToQ96(target, auction.tickSpacing);
  if (maxPriceQ96 <= auction.floorPrice) {
    return { action: "abstain", reason: `fair value ${fairValue.toFixed(2)} minus margin is not above the floor ${q96ToUsdc(auction.floorPrice).toFixed(2)}` };
  }
  if (maxPriceQ96 <= auction.clearingPrice) {
    return { action: "abstain", reason: `max price ${q96ToUsdc(maxPriceQ96).toFixed(2)} not above clearing ${q96ToUsdc(auction.clearingPrice).toFixed(2)}` };
  }
  return { action: "bid", maxPriceQ96, maxPriceUsdc: q96ToUsdc(maxPriceQ96), amount, ignoresMandate: !profile.respectsMandate };
}

export async function governed(profile: AgentProfile, account: Address, key: GovernedKey, target: Address, params: Hex, signer: Role = profile.role) {
  const { hash, receipt, rejection } = await executeAsAgent({ blox: account, agent: signer, broadcaster: "BROADCASTER", target, key, executionParams: params });
  if (rejection || !receipt) throw new Error(`${key} rejected: ${rejection?.errorName ?? "no receipt"}`);
  const outcome = readInnerOutcomes(receipt, { address: account })[0];
  if (outcome?.statusName !== "COMPLETED") throw new Error(`${key} failed: ${outcome?.statusName ?? "no outcome"}`);
  return hash!;
}

export async function ensureAllowances(profile: AgentProfile, account: Address, auction: Address, amount: bigint) {
  const usdc = SEPOLIA.mockUsdc as Address;
  const permit2 = SEPOLIA.permit2 as Address;
  const txs: string[] = [];
  const erc20Allowance = await publicClient.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [account, permit2] });
  if (erc20Allowance < amount) {
    txs.push(await governed(profile, account, "usdcApprove", usdc, encodeAbiParameters(parseAbiParameters("address, uint256"), [permit2, maxUint256]), OWNER));
  }
  const [allowed, expiration] = await publicClient.readContract({ address: permit2, abi: permit2Abi, functionName: "allowance", args: [account, usdc, auction] });
  if (allowed < amount || BigInt(expiration) * 1000n < BigInt(Date.now())) {
    txs.push(
      await governed(
        profile,
        account,
        "permit2Approve",
        permit2,
        encodeAbiParameters(parseAbiParameters("address, address, uint160, uint48"), [usdc, auction, MAX_UINT160, Number(MAX_UINT48)]),
        OWNER,
      ),
    );
  }
  return txs;
}

export async function preflight(account: Address, auction: Address, args: readonly [bigint, bigint, Address, bigint, Hex], attempts = 3) {
  try {
    await publicClient.simulateContract({ address: auction, abi: auctionAbi, functionName: "submitBid", args, account } as any);
    return { ok: true as const, reason: "accepted by the auction and the validation hook" };
  } catch (error) {
    const reason = explainRevert(revertData(error));
    if (attempts <= 1 || reason.startsWith("hook:")) return { ok: false as const, reason };
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    return preflight(account, auction, args, attempts - 1);
  }
}

export async function submitBid(profile: AgentProfile, account: Address, product: Product, plan: Extract<BidPlan, { action: "bid" }>) {
  const state = await auctionState(product.auction);
  const hookData = encodeAbiParameters(parseAbiParameters("string"), [profile.label]);
  const args = [plan.maxPriceQ96, plan.amount, account, state.floorPrice, hookData] as const;
  const check = await preflight(account, product.auction, args);
  if (!check.ok && profile.respectsMandate) return { sent: false, accepted: false, reason: check.reason };

  const { hash, receipt } = await executeAsAgent({
    blox: account,
    agent: profile.role,
    broadcaster: "BROADCASTER",
    target: product.auction,
    key: "submitBid",
    executionParams: encodeAbiParameters(parseAbiParameters("uint256, uint128, address, uint256, bytes"), args),
    sendRejected: true,
  });
  const outcome = receipt ? readInnerOutcomes(receipt, { address: account })[0] : undefined;
  const accepted = outcome?.statusName === "COMPLETED";
  const bidIds = receipt
    ? parseEventLogs({ abi: auctionAbi, logs: receipt.logs, eventName: "BidSubmitted" as any }).map((log: any) => log.args.id as bigint)
    : [];
  const reason = accepted ? "bid recorded by the auction" : (outcome?.failure?.raw ?? outcome?.result) ? explainRevert((outcome?.failure?.raw ?? outcome?.result) as Hex) : check.reason;
  return { sent: true, accepted, reason, tx: hash ? txUrl(hash) : undefined, hash, bidId: bidIds[0]?.toString() };
}

export { readMandate };
