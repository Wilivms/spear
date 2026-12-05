export const Q96 = 1n << 96n;

export type Mandate = { maxNotional: bigint; maxRiskClass: number; expiry: bigint };

export type PlanProfile = { marginBps: number; budgetUsdc: number; respectsMandate: boolean };

export type AuctionView = { clearingPrice: bigint; floorPrice: bigint; tickSpacing: bigint; startBlock: bigint; endBlock: bigint; block: bigint };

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

export function limitPrice(fairValue: number, marginBps: number) {
  return fairValue * (1 - marginBps / 10_000);
}

export function planBid(params: {
  profile: PlanProfile;
  product: { riskClass: number };
  fairValue: number;
  mandate?: Mandate;
  usedNotional: bigint;
  nowSeconds: number;
  auction: AuctionView;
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

  const target = limitPrice(fairValue, profile.marginBps);
  const maxPriceQ96 = usdcPriceToQ96(target, auction.tickSpacing);
  if (maxPriceQ96 <= auction.floorPrice) {
    return { action: "abstain", reason: `fair value ${fairValue.toFixed(2)} minus margin is not above the floor ${q96ToUsdc(auction.floorPrice).toFixed(2)}` };
  }
  if (maxPriceQ96 <= auction.clearingPrice) {
    return { action: "abstain", reason: `max price ${q96ToUsdc(maxPriceQ96).toFixed(2)} not above clearing ${q96ToUsdc(auction.clearingPrice).toFixed(2)}` };
  }
  return { action: "bid", maxPriceQ96, maxPriceUsdc: q96ToUsdc(maxPriceQ96), amount, ignoresMandate: !profile.respectsMandate };
}
