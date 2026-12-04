export const MIN_MARGIN_BLOCKS = 10;

export type Margin = { ok: boolean; opens: number; block: number; blocksLeft: number; reason: string };

export function preparationMargin(opens: number, block: number, minBlocks = MIN_MARGIN_BLOCKS): Margin {
  const blocksLeft = opens - block;
  if (blocksLeft >= minBlocks) return { ok: true, opens, block, blocksLeft, reason: `bids prepared ${blocksLeft} blocks before the auctions open (minimum ${minBlocks})` };
  const late = blocksLeft > 0 ? `only ${blocksLeft} block(s) left before the auctions open at block ${opens}` : `the auctions opened at block ${opens}, ${-blocksLeft} block(s) ago`;
  return { ok: false, opens, block, blocksLeft, reason: `preparation late: ${late}, minimum is ${minBlocks}. Stopped before bidding; redeploy with a longer --start-delay and run again with --fresh.` };
}
