# Feasibility checks — Dec 4, 2026 (00:10–01:00 Paris)

Each check was done against the partners' source code and live Sepolia state (block ~12,265,900). Every address below was confirmed to hold contract code.

## 1. Uniswap CCA validation hook ✅

Source: `Uniswap/continuous-clearing-auction` @ `ce78b4d` (Oct 22, 2026).

```solidity
interface IValidationHook {
    function validate(uint256 maxPrice, uint128 amount, address owner, address sender, bytes calldata hookData) external;
}
```

- Called inside `_submitBid` **before** the bid is recorded. A revert rejects the bid, and the reason bubbles up as `ValidationHookCallFailed(reason)`, so the demo can show *why* a bid was refused.
- `sender` is `msg.sender` of `submitBid`, i.e. the account paying. `owner` is the bid owner (can differ).
- `validate` is **not `view`**: the hook can keep state (e.g. cumulative exposure per agent).
- The bid currency is pulled from `msg.sender` through **Permit2** before the hook runs. The bidding account must hold the currency and have approved Permit2.
- Reference hooks in the repo: `BaseERC1155ValidationHook` (requires `sender == owner` + holding a soulbound ERC1155) and `GatedERC1155ValidationHook` (same, until an expiration block). Our hook follows the same pattern, with `ValidationHookIntrospection` (ERC-165).
- Auction creation: `ContinuousClearingAuctionFactory.create(token, amount, abi.encode(AuctionParameters), salt)`, then transfer the tokens and call `onTokensReceived()`. `AuctionParameters` has a `validationHook` field.
- Issuance schedule: `auctionStepsData`, packed `uint64` steps (24-bit MPS rate, 40-bit block count; 1e7 MPS = 100%).

| Contract (Sepolia) | Address |
|---|---|
| CCA Factory v2.1.0 | `0x000000001F26a0044BaA66024e7b6599c61963F8` (correction Dec 4: `0x89Dd…1ff` is an LBP strategy contract, not the factory; address from the CCA README) |
| AdvancedLBPStrategyFactory | `0xdC3553B7Cea1ad3DAB35cBE9d40728C4198BCBb6` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

Auction → v4 pool (checked Dec 4): the Liquidity Launcher path does not work with CCA v2.1.0 on Sepolia (v2.0.0 LBP factory calls `initializeDistribution`, the v2.1.0 CCA factory only has `create`; v3 LBPStrategy not deployed). v4 PoolManager `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` and PositionManager `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` are live; the pool is seeded directly at the clearing price.

## 2. ENSv2 on Sepolia ✅

Addresses match the canonical deployments page (docs.ens.domains/ens-deployments).

| Contract | Address |
|---|---|
| ETHRegistrar | `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3` |
| ETHRegistry | `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` |
| RootRegistry | `0xb458d6a3a77919449d03e7a6903c26827c1ec43f` |
| UniversalResolverV2 | `0x24e1d8e068620b647ca097f961a61055f4f42d72` |
| PermissionedResolverImpl | `0x115eb53f0c60696633855f90b138178fb40b2b2c` |
| VerifiableFactory | `0xda70306c98e97ece36f997a21368e53298572991` |
| MockUSDC (registration currency) | `0x240b0316df57887dbbe58b586508b19e633a14aa` |

- Registration: `commit` → wait ≥ 60 s (max 24 h) → `register(label, owner, secret, subregistry, resolver, duration, paymentToken, referrer)`. Paid in USDC. Minimum duration 28 days.
- Measured price: **8.000021 USDC / year** for a 5+ letter name. `MockUSDC.mint(address,uint256)` is open, so registration costs nothing real.
- `spear.eth` is **available**.
- Onchain lookup works without offchain resolution: `ETHRegistry.getResolver(label)` returns the name's resolver; subnames go through `getSubregistry(label)`.
- **Correction (Dec 4, Phase 1).** The deployed PermissionedResolver (`0x115e…2b2c`, source: `ensdomains/contracts-v2` branch `post-audit-2`, not `main`) has **no direct `addr(node)` / `data(node, key)` getters**. Reads go through ENSIP-10 `resolve(dnsName, abi.encodeCall(addr/data/text, (node, …)))`; writes are name-based: `setAddress(name, coinType, bytes)`, `setData(name, key, bytes)`, `setText(name, key, string)`. A user resolver is a `VerifiableFactory.deployProxy(impl, salt, initialize(Grant[] grants, bytes[] calls))` proxy. Binary data records still let a contract read a structured mandate onchain: `data("spear.mandate") = abi.encode(maxNotional, maxRiskClass, expiry)`.
- Per-key permissions (Enhanced Access Control): `ROLE_SET_DATA` on `resource("spear.mandate")`, `ROLE_SET_TEXT` on `resource(key)`, granted with `grantRoles` or `grantSetterRoles(setter, account)`, let the owner delegate a single record to an agent.

## 3. Bloxchain on Sepolia ✅

Source: `PracticalParticle/Bloxchain-Protocol` @ `7f460af` (Dec 2, 2026); `@bloxchain/contracts` 2.0.0, `@bloxchain/sdk` 2.0.2. Official Sepolia catalog `createx-v1.1.0` (updated 2026-12-02).

| Contract | Address |
|---|---|
| BasicFactory | `0xd0b7fb73518a6f02a06213c909ecb9f410c48da8` |
| BasicAccount (template) | `0xcd82b509a099b69e612ebc8c20bbe9f900b17402` |

- `BasicFactory.cloneBlox(owner, broadcaster, recovery, timeLockPeriodSec)` mints an account; `timeLockPeriodSec` must be 1 to 90 days.
- **`BasicFactory.isClone(address)`**: our hook can check onchain that a bidder is an official Bloxchain account.
- `GuardController` enforces a **per-selector target whitelist**: an execution is valid only if the target is whitelisted for that function selector. The agent's account can be allowed to call `submitBid` on approved auctions only.
- Roles (`RuntimeRBAC`): owner, broadcaster, recovery + custom roles with per-function actions. Meta-tx flow: the **signer** (the agent key, with `SIGN_META_REQUEST_AND_APPROVE`) signs EIP-712, the **broadcaster** executes `requestAndApproveExecution`. A role cannot both sign and execute the same selector.
- Direct `executeWithTimeLock` waits ≥ 1 day, too slow for an auction, so bids go through the **meta-tx path** (no delay).
- Bloxchain whitelists *selectors and targets*, not *amounts*. Size limits will be enforced by our hook (from the ENS mandate record).
- Gas: `cloneBlox` uses ~76.7M gas on Sepolia (above the old 2^24 cap, allowed since Glamsterdam). At the measured gas price (~0.00000003 gwei) the cost is negligible.

## Resulting hook design (first draft)

`SpearValidationHook.validate(maxPrice, amount, owner, sender, hookData)` reverts unless:

1. `sender == owner` (the bidding account owns the bid);
2. `BasicFactory.isClone(sender)` (official Bloxchain governed account);
3. `hookData` names an ENS label; `ETHRegistry.getResolver(label).addr(node) == sender` (the name points to this account);
4. the name's `data(node, "spear.mandate")` record exists, and the bid fits it (product risk class allowed, cumulative notional ≤ cap). The hook records cumulative notional per account.

Demo of an **allowed** vs **rejected** action:
- allowed: the agent signs a `submitBid` meta-tx on a whitelisted auction within its mandate;
- rejected by Bloxchain: the agent tries to send USDC to an arbitrary address (selector/target not whitelisted);
- rejected by the hook: a bid above the mandate cap, or from an account without an ENS name / not a Bloxchain clone.

## Needed from Wiliams
- Sepolia ETH on the deployer wallet (balance measured: 0). Gas is cheap; ~0.05 ETH is plenty.

## 4. Gas on Sepolia after Glamsterdam (Dec 4, measured)

Foundry 1.4's local EVM underestimates contract creation by about 6.6x on Sepolia (oracle: 0.59M locally, 3.94M from the node's `eth_estimateGas`). Deploy with `--gas-estimate-multiplier 1000`; unused gas is refunded. Gas price is ~0.00000006 gwei, so the full deployment (~72M gas) cost almost nothing.
