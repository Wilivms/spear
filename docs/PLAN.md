# PLAN — S.P.E.A.R.

Work phase by phase. Tick boxes in this file as you go. Do not start a phase before the previous one's tests pass, unless a phase is blocked only by something Wiliams must do (then move on to what is not blocked and say so).

## Architecture in one picture

```
Issuer (HUMAN_OWNER)
  └─ publishes a structured product: ERC20 note token + onchain payoff contract + term sheet (markdown)
  └─ sells it through a Uniswap CCA whose validation hook = SpearValidationHook

Bidding agent (ALPHA, BETA, ROGUE)
  identity  : ENSv2 name  <label>.eth → addr = its Bloxchain account
  mandate   : ENSv2 data record "spear.mandate" = abi.encode(maxNotional, maxRiskClass, expiry)
  account   : Bloxchain BasicAccount (owner = HUMAN_OWNER, broadcaster = BROADCASTER),
              agent key = custom role allowed to sign meta-tx for: USDC.approve(Permit2), Permit2.approve(USDC, auction), auction.submitBid
              target whitelist = MockUSDC, Permit2, approved auctions only
  brain     : LLM reads term sheet → payoff DSL (JSON) → deterministic pricer (Monte Carlo) →
              scenario check against the onchain payoff contract (eth_call) → multi-model vote → bid or abstain

SpearValidationHook.validate(maxPrice, amount, owner, sender, hookData) reverts unless:
  1. sender == owner
  2. BasicFactory.isClone(sender)
  3. hookData = abi.encode(string label); ETHRegistry.getResolver(label).addr(node) == sender
  4. mandate record exists, not expired, product riskClass ≤ maxRiskClass, cumulative notional(sender) + amount ≤ maxNotional
  (stateful: tracks cumulative notional per sender)

After the auction: claim tokens, proceeds → Uniswap v4 pool (secondary market) if the Liquidity Launcher path works on Sepolia; settlement at maturity from oracle fixings.
```

Addresses and interfaces: see `docs/feasibility.md`. Auction currency = ENS **MockUSDC** `0x240b0316df57887dbbe58b586508b19e633a14aa` (6 decimals, `mint(address,uint256)` open).

## Phase 0 — Setup
- [x] Clone ok, work inside the repo. `.env` is gitignored (`git check-ignore .env`).
- [x] Generate 6 Sepolia keys locally (`cast wallet new`): DEPLOYER, HUMAN_OWNER, BROADCASTER, AGENT_ALPHA, AGENT_BETA, AGENT_ROGUE. Write `<ROLE>_PRIVATE_KEY` and `<ROLE>_ADDRESS` to `.env`, plus `SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com`. Copy `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` from `../.env` into `.env` **without printing them**. Commit a `.env.example` with empty values.
- [x] Print only the role → address table. Ask Wiliams to fund DEPLOYER with ~0.05 Sepolia ETH. Write `scripts/fund.ts` that later splits gas to the other roles.
- [x] Foundry project in `contracts/` (`forge init --no-git`), deps: `Uniswap/continuous-clearing-auction`, `PracticalParticle/Bloxchain-Protocol` (or `@bloxchain/contracts`), OpenZeppelin. TS workspace in `agents/` (viem, zod, `@anthropic-ai/sdk`, `@bloxchain/sdk`).
- [x] CI-free sanity: `forge build` and `npm run typecheck` pass.

## Phase 1 — Contracts (Foundry, fork tests against live Sepolia)
- [x] `SpearOracle`: owner-set price feed for a simulated underlying (e.g. "SPX-like index", 8 decimals), records fixings by date. Honest README note: simulated underlying on testnet.
- [x] `IPayoff` + three payoff contracts, each with `payoffPerNote(uint256[] fixings) view returns (uint256 usdcPerNote)` and the term parameters as public immutables:
  1. `CapitalProtectedNote`: 100% protection, 70% participation in the underlying's rise at maturity.
  2. `KnockInReverseConvertible`: 8% coupon, strike 100%, knock-in barrier 60% observed on **every fixing including the final one**; if knocked in and final < strike, redemption = final/initial.
  3. `SharkFinNote` (the "unusual" product): 100% protection, 100% participation up to 130%; if **any** fixing ≥ 130%, knock-out → fixed 5% rebate.
- [x] `SpearNote` (ERC20): one token per product, links to its payoff contract, `termsHash` (keccak of the term sheet markdown), maturity, `settle()` after maturity reads oracle fixings and lets holders redeem USDC from the issuer's escrow.
- [x] `SpearValidationHook` as described above, ERC-165 via `ValidationHookIntrospection`. Constructor: ETHRegistry, BasicFactory, product riskClass. Custom errors with clear names (`NotBloxchainAccount`, `EnsNameMismatch`, `NoMandate`, `MandateExpired`, `RiskClassTooHigh`, `NotionalCapExceeded`, `SenderMustBeOwner`).
- [x] Verify in the ENSv2 source how `node` is computed for `<label>.eth` in PermissionedResolver (namehash expected) and use exactly that.
- [x] Tests (fork Sepolia): every hook revert path; a full CCA lifecycle with the real factory (create, fund, bids allowed and rejected, end, claim); each payoff on a scenario grid (including barrier exactly hit, knock-in only on the final fixing); time travel from today to +30 days.
- [x] Deploy script `script/Deploy.s.sol` (deployed on Sepolia Dec 4, addresses in `deployments/sepolia.json`): oracle, 3 payoffs, 3 notes, hook(s). Save addresses to `deployments/sepolia.json`.

## Phase 2 — Identity and mandates (TS scripts, live Sepolia)
- [x] **Mandate integrity**: the ENS names belong to HUMAN_OWNER (the principal). The agent's Bloxchain account has NO write permission on the resolver, especially on `spear.mandate`. Fork test proving an agent cannot change its own mandate; `check.ts` verifies owner and roles.
- [x] **Oracle key**: new key FIXING_AGENT (generated locally, never printed, funded by `fund.ts`) owns `SpearOracle`. The issuer must not set the fixings that decide what it pays. README limit: "trusted oracle on testnet". Done in `Deploy.s.sol`; the live Phase 1 oracle (owner DEPLOYER) is replaced by the Phase 4b redeploy.
- [x] `scripts/fund.ts`: send gas to all roles, mint MockUSDC to HUMAN_OWNER and the agent accounts.
- [x] `scripts/bloxchain.ts`: `BasicFactory.cloneBlox(HUMAN_OWNER, BROADCASTER, HUMAN_OWNER, 1 day)` for ALPHA, BETA, ROGUE (use the SDK and the `sendWithGasLimit` from Bloxchain's `official-deployed-addresses.json` for Sepolia). Create the agent role and permissions, whitelist targets (MockUSDC, Permit2, the auctions). ROGUE gets the same role.
- [x] `scripts/ens.ts`: commit → wait 60 s → register `alpha-spear`, `beta-spear`, `rogue-spear` (or subnames of `spear.eth` if simple) paid with MockUSDC; set `addr` = the agent's Bloxchain account; set `data("spear.mandate")`. ALPHA: high cap, risk class 3. BETA: medium cap, risk class 2. ROGUE: tiny cap, risk class 1. Also set ENSIP-26 text records (`agent-context`, `description`) and, if an ERC-8004 registry exists on Sepolia, the ENSIP-25 `agent-registration[...]` record.
- [x] `scripts/check.ts`: reads everything back onchain and prints a table (name → account → isClone → mandate).

## Phase 3 — Auctions
- [x] Validate auction creation on fork (factory v2.1.0, hook bound, fund, `onTokensReceived`). A test auction on Sepolia is fine but must use **dedicated hooks** (a hook binds to one auction only).
- [x] **Do not create the demo auctions before the agents (Phase 4) work**, or they end with no bids.
- [x] Check the Liquidity Launcher / `AdvancedLBPStrategyFactory` path for creating the v4 pool at the end. If it works on Sepolia, use it; if not, document why and create the v4 pool directly after the auction. Result: not usable on Sepolia. The only deployed LBP factory (v2.0.0, deprecated) calls `initializeDistribution` on its initializer factory, while the CCA v2.1.0 factory exposes `create` (checked in both bytecodes); v3 `LBPStrategy` has no Sepolia deployment. The pool is created directly with `src/libraries/V4PoolSeeder.sol` (PositionManager `initializePool` at the clearing price + full-range `MINT_POSITION`/`SETTLE_PAIR`), tested in `AuctionFork.t.sol`.

## Phase 4 — Agents (TS)
- [x] `agents/src/translate.ts`: LLM (Claude by default) turns the term sheet markdown into a payoff DSL validated with zod (observations, barriers, coupons, caps, rebates, protection).
- [x] `agents/src/pricer.ts`: deterministic Monte Carlo (GBM, seeded RNG, fixed vol/rate assumptions declared per agent) on the DSL → fair value per note.
- [x] `agents/src/verify.ts`: scenario grid targeted at barriers and dates; compare DSL payoff vs `payoffPerNote` via `eth_call`. Any mismatch → abstain.
- [x] `agents/src/vote.ts`: 3 translations (Claude, GPT-OSS and Qwen on Groq; Gemini dropped when its free quota ran out); bid only if the DSLs agree.
- [x] `agents/src/bid.ts`: maxPrice = fair value − required margin; size within mandate; build the Bloxchain meta-tx (agent signs), BROADCASTER executes `requestAndApproveExecution`.
- [x] `agents/src/run.ts`: runs ALPHA, BETA, ROGUE on the 3 auctions and logs every decision (translation, price, verification, bid or rejection reason) to `agents/logs/*.jsonl`.
- [x] Demo of allowed vs rejected: ALPHA bids (allowed); ROGUE bids above its cap (rejected by the hook with `NotionalCapExceeded`); ROGUE tries to send USDC to a random address (rejected by Bloxchain, target not whitelisted). Capture tx hashes. Done on a Sepolia fork (`agents/logs`, fork runs gitignored); live hashes come from the Phase 4b demo run.
- [x] Unit tests for pricer and DSL (known closed forms where they exist, e.g. the protected note vs Black-Scholes call), with an injectable clock.

## Phase 4b — Demo run (after the agents work)
- [x] `scripts/demo-run.ts`, one command: redeploy oracle, payoffs, notes and hooks with a schedule **relative to launch** (params: auction duration, fixing spacing, number of fixings) → create the 3 auctions → agents bid → FIXING_AGENT records each fixing on time → settle and redeem at maturity → v4 pool. The whole cycle fits in a few hours and must end by **Sunday noon** so settlement is in the video.
- [x] The Phase 1 deployment (first fixing Dec 4 23:49 UTC, maturity Dec 6 23:49 UTC) is obsolete for the demo: its observations start before any auction and maturity falls after the deadline.
- [x] No hardcoded dates; time-travel tests to +30 days.
- [x] Live run 4 (Dec 4, 08:40–11:00 UTC): sized auctions (112 / 112 / 80 notes, floor 90), clearing 100 / 100 / 102, v4 pools #42920–42922, settled 100 / 100 / 108, alpha redeemed every note. Hashes in the README.

## Phase 5 — Front (Next.js, one page)
- [x] Read-only everywhere except `/live`: **no private key in the front or on a server, ever.** Pages read chain state through the public Sepolia RPC and agent decisions from committed log files (`agents/logs/*.jsonl` exported to `web/public/data/`). The agents' transactions come from scripts, never from the site.
- [x] `/live` is the only page where a wallet connects. The visitor's own browser wallet signs (mint test USDC, approve Permit2, submitBid); the site only builds the calls and simulates them first. Nothing is signed or relayed by the site.
- [x] Follow `docs/DESIGN.md` (dark, particle canvas, GSAP + ScrollTrigger + Lenis, Geist / Instrument Serif / Geist Mono / Doto).
- [x] App lives in `web/` so it can be deployed on Vercel with root directory `web` (Claude in the chat handles the Vercel deployment).
- [x] Product cards (term sheet, risk class, auction status, clearing price), live bids with agent ENS names, accepted/rejected with the revert reason, each agent's reasoning (fair value, verification result, vote).
- [x] Links to Sepolia Etherscan for every tx. Keep it simple and clean.

## Phase 6 — Submission
- [x] README: the *sub hasta* story, problem, architecture diagram, partner integrations with code links, deployed addresses, how to run, limits (simulated underlying, testnet).
- [x] Demo script for a video under 4 minutes (no speed-up).
- [x] Final AI_USAGE update (to complete after the video).
