import { encodeAbiParameters, maxUint256, parseAbiParameters, parseEventLogs, type Address, type Hex } from "viem";
import { readInnerOutcomes } from "@bloxchain/sdk";
import { SEPOLIA, publicClient, txUrl, type Role } from "../../scripts/lib/env.js";
import { executeAsAgent, type GovernedKey } from "../../scripts/lib/blox.js";
import { auctionAbi, auctionState, erc20Abi, explainRevert, permit2Abi, readMandate, revertData } from "./chain.js";
import type { AgentProfile } from "./profiles.js";
import type { BidPlan } from "./plan.js";

export { planBid, q96ToUsdc, usdcPriceToQ96, type BidPlan } from "./plan.js";

const OWNER: Role = "HUMAN_OWNER";

const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT48 = (1n << 48n) - 1n;

export type Product = { key: string; auction: Address; hook: Address; riskClass: number };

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
