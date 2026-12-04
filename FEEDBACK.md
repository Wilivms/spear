# Feedback for Uniswap: building on the Continuous Clearing Auction

S.P.E.A.R. sells tokenized structured notes through CCA v2.1.0 on Sepolia, gates every bid with a custom validation hook, and seeds a Uniswap v4 pool at the clearing price after the auction. These notes come from building that end to end in three days, mostly against the live Sepolia deployment and a fork of it.

## What worked well

- **The validation hook is the right primitive.** `validate(maxPrice, amount, owner, sender, hookData)` runs before the bid is recorded, is not `view` (our hook keeps the cumulative notional of each bidder), and its revert bubbles up as `ValidationHookCallFailed(bytes)`. We decode the inner error and show it to the user, e.g. `RiskClassTooHigh(2, 1)`. This one feature made agent mandates enforceable onchain.
- **`hookData` is free-form**, so a bidder can pass an ENS label and the hook resolves it. No extra registry needed.
- **The factory is easy to call**: `create(token, amount, abi.encode(AuctionParameters), salt)`, transfer the tokens, `onTokensReceived()`. Our fork tests run the whole lifecycle against the real Sepolia factory.
- **Price discovery behaves as described.** Once supply was sized below the agents' demand, the clearing price moved from the 90 USDC floor to 100–102 USDC, just under the agents' fair values.

## What cost us time

1. **Which address is the factory.** We first wired `0x89Dd5691e53Ea95d19ED2AbdEdCf4cBbE50da1ff` as the Sepolia CCA factory. It is an LBP strategy contract. The only reliable source we found is the CREATE2 address in the CCA README (`0x000000001F26a0044BaA66024e7b6599c61963F8`). A deployments table per network and version, with the contract name verified on Etherscan, would have saved an hour.
2. **Liquidity Launcher does not work with CCA v2.1.0 on Sepolia.** The only `AdvancedLBPStrategyFactory` deployed there (v2.0.0, `0xdC3553B7Cea1ad3DAB35cBE9d40728C4198BCBb6`) calls `initializeDistribution` (selector `0x03770504`) on its initializer factory, while the v2.1.0 CCA factory only exposes `create` (`0x4aaa5b37`). We checked both bytecodes. The v3 `LBPStrategy` has no Sepolia deployment. We seed the v4 pool ourselves (PositionManager `initializePool` + full-range `MINT_POSITION` / `SETTLE_PAIR`). A compatibility matrix (launcher version ↔ CCA version ↔ network) would help.
3. **Tick spacing with mixed decimals.** Prices are Q96 *currency per token unit*. With a 6-decimal currency and an 18-decimal token, one USDC per note is `(1e6 << 96) / 1e18`, and the floor must be an exact multiple of the tick. We first used a 1 USDC tick, so two agents with fair values of 102.5 and 104.0 both rounded their max price down to 100 and one of them could never be filled. A worked example for 6/18 decimals in the docs would prevent this.
4. **Exiting a bid filled exactly at the clearing price.** `exitBid` reverts for such bids; `exitPartiallyFilledBid` needs `lastFullyFilledCheckpointBlock` and `outbidBlock` hints. There is no view that returns them, so we walk the checkpoint linked list (`lastCheckpointedBlock`, `checkpoints(block).prev/next`) offchain. A helper lens contract or SDK function would make this safe for integrators.
5. **`currencyRaised()` only moves at checkpoints**, so a UI reading it during the auction shows 0 until someone checkpoints. Worth a line in the docs.
6. **`AUCTION_BLOCKS` must divide 1e7** when the steps use a constant rate (`MPS_TOTAL / blocks` must be exact). Easy to hit when choosing a demo duration.

## What was missing in the docs

- A Permit2 walkthrough for bidders: the currency is pulled from `msg.sender` through Permit2 *before* the hook runs, so a smart account must approve Permit2 and set a Permit2 allowance for the auction first.
- An example of decoding `ValidationHookCallFailed` inner errors in a frontend.
- How unsold supply and partially filled bids are settled after `endBlock` (`sweepUnsoldTokens`, `sweepCurrency`, `claimTokens`, in which order and by whom).

## Beyond Uniswap: one gap we found in Bloxchain

Not Uniswap feedback, but it shaped the same flow. Bloxchain's `BasicAccount` has no ERC-1271 `isValidSignature`, so the account each agent bids from cannot sign a consent proof (ENSIP-28), a permit or a Permit2 signature transfer. We kept the official clone, because the auction hook trusts `isClone`, and wrote the missing piece as an upstream proposal with tests: [`proposals/bloxchain-erc1271`](proposals/bloxchain-erc1271). The PR text is ready; it has not been sent yet.
