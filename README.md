# 🔱 S.P.E.A.R.

**Structured Products Exchange for Agents with Rules**

> In ancient Rome, public auctions were held *sub hasta*: "under the spear". A spear planted in the ground marked an official sale, held under public authority. S.P.E.A.R. brings that idea onchain: an official auction for structured products, where only identified agents acting under a mandate may bid.

Built solo for [ETHGlobal Agentic Markets 2026](https://ethglobal.com/events/agenticmarkets), on Sepolia.

## For judges: the project in 2 minutes

Built solo in three days. Live app: [spear-blush.vercel.app](https://spear-blush.vercel.app) · try it yourself: [/live](https://spear-blush.vercel.app/live)

**The problem.** Retail structured notes are sold at prices nobody can check: the issuer sets the price, and there is no real secondary market. Letting AI agents buy them does not fix this alone: an agent can misread a term sheet, invent a price or ignore its owner's limits.

**The idea.** Sell the notes in an onchain auction where only governed agents may bid. A retail investor or a fintech delegates to an agent under an ENS mandate; competing agents that price verifiably set the price, instead of the issuer.

**What makes it work**
- **The rules are enforced onchain, not promised.** Our Uniswap CCA validation hook rejects any bid that is not from a Bloxchain account, not tied to its ENS name, or outside the mandate stored in ENS. A normal wallet, including yours on `/live`, is refused with the reason.
- **ENS holds the mandate.** It is a data record that the hook reads onchain. Each agent can write one status record and nothing else (Enhanced Access Control).
- **Bloxchain limits what the agent key can sign.** It can bid, redeem, write its status and, for alpha, buy on the pool. Sending funds out or approving a third party is refused onchain.
- **The LLM never sets a price.** Three models translate the term sheet; their answer is checked against the onchain payoff on 83 to 425 scenarios per product, and a deterministic Monte Carlo engine prices it.
- **A full lifecycle on Sepolia.** Three notes, auctions clearing between the floor and fair values, Uniswap v4 pools at the clearing price, knock-out and knock-in, settlement, redemption. Every step has an Etherscan link.
- **Live during judging.** A second series settles on Chainlink prices (Dec 7–9). Anyone can trigger its fixings from `/live`, and alpha already bought on its v4 pools, only up to its price limit.
- **Replay it with your own mandate.** On [/demo](https://spear-blush.vercel.app/demo), give an agent a budget, a risk class and a margin: it runs the real agent code on run 5's prices and fixings, and shows each decision, your P&L and what the issuer price would have cost. Nothing is sent onchain.
- **Agents you can talk to.** Each agent has an ERC-8004 identity and read-only MCP and A2A endpoints, all declared in its ENS records (ENSIP-25, 26, 28, 31).
- **Tested against the real contracts.** Unit tests, fork tests on the live Sepolia CCA factory, ENSv2, Bloxchain and Chainlink, and time-travel tests up to 30 days ahead.
- **Given back to the partners.** Detailed feedback for Uniswap in [FEEDBACK.md](FEEDBACK.md), and an ERC-1271 extension proposal for Bloxchain with tests in [proposals/bloxchain-erc1271](proposals/bloxchain-erc1271).
- **Honest about its limits.** What the demo simplifies is listed in [Demo choices and limits](#demo-choices-and-limits). A security hole we found in our own setup and fixed (agent keys could approve a third party) is described under Bloxchain in [Partner integrations](#partner-integrations).

## For judges: try it in 2 minutes

Without a wallet: open [/demo](https://spear-blush.vercel.app/demo), set a mandate (budget, risk class, margin) and see what the agent would have bought in run 5, at which price, and what it paid back. It runs the real agent code; nothing is sent onchain.

With any Sepolia wallet and a little Sepolia ETH for gas, on [spear-blush.vercel.app/live](https://spear-blush.vercel.app/live):

1. Connect the wallet, mint test USDC (a free mock), approve Permit2 and allow the auction.
2. Bid on the **sandbox auction**, open to everyone until block 12332767 (about Dec 13). Simulate first: the page shows the validation hook's refusal and the reason in plain words (`NotBloxchainAccount`: your wallet is not a governed agent account). Send it anyway to see the revert onchain.
3. Read the **fleet board**: the last `agent-status` each agent wrote to its ENS name, with the transaction.
4. Read an **agent passport**: the ENS records the hook checks (mandate, account, owner, ERC-8004 identity, A2A and MCP endpoints).
5. From Dec 7, 14:00 UTC, record a fixing of the **market series** yourself (section 5 of `/live`). Your wallet calls the oracle, which reads Chainlink ETH/USD onchain. It refuses an early, stale or repeated fixing.
6. On the [home page](https://spear-blush.vercel.app), read the full cycle already played onchain: bids accepted and refused, clearing prices, fixings, knock-out and knock-in, settlements and redemptions, each with its Etherscan link. The same run is summarised in [What happened in run 5](#what-happened-in-run-5).

What a judge cannot do: watch an auction run live, or rerun the full cycle. A run needs the issuer, broadcaster and fixing keys and API keys for three LLMs, held by the operator of the agents, as for any agent acting under a mandate. The demo video shows the live run; every transaction it shows is on Sepolia.

## The problem

Retail structured products (capital-protected notes, reverse convertibles, shark fins) are sold at prices nobody can check. Issuer pricing carries a systematic markup over fair value ([Henderson & Pearson, "The dark side of financial innovation", Journal of Financial Economics, 2011](https://doi.org/10.1016/j.jfineco.2010.12.006)), there is no real secondary market, and access depends on whether a distributor decides the buyer "understands" the product.

Letting AI agents buy them does not fix this by itself. An agent can misread a term sheet, hallucinate a price, or simply ignore what its owner allowed it to do.

## Who gains, and by how much

**The buyer.** Measured on run 5, per note, in USDC. The table is printed by [`scripts/who-gains.ts`](scripts/who-gains.ts) from the [run 5 log](agents/logs/sepolia-demo-2026-12-05T00-37-45-624Z.jsonl), and a test checks that the README shows exactly its output.

| Note | Fair value alpha / beta / rogue | Clearing (run 5) | Issuer price (mean fair value + 8%) | Buyer pays less than the issuer price by | Clearing below mean fair value by |
| --- | --- | --- | --- | --- | --- |
| Capital-Protected Note | 102.45 / 103.98 / 100.98 | 100.86 | 110.67 | 9.81 USDC (8.9%) | 1.6% |
| Shark-Fin Note | 102.25 / 101.62 / 102.32 | 98.56 | 110.23 | 11.67 USDC (10.6%) | 3.4% |
| Knock-In Reverse Convertible | 104.43 / 104.05 / 104.48 | 102.86 | 112.67 | 9.81 USDC (8.7%) | 1.4% |

The issuer price is the mean of the three agents' fair values plus 8%: Henderson & Pearson found that the offering prices of 64 issues of a retail structured product were on average almost 8% above fair value ([Journal of Financial Economics, 2011](https://doi.org/10.1016/j.jfineco.2010.12.006)). Stoimenov & Wilkens report the same overpricing at issue in the German market, larger for products with exotic features ([Journal of Banking & Finance, 2005](https://doi.org/10.1016/j.jbankfin.2004.11.001)); the shark fin and the knock-in reverse convertible are barrier products of that kind.

So on run 5 the agents paid 8.7% to 10.6% less than a typical issuer price, and 1.4% to 3.4% less than their own mean fair value.

These gains are measured with each agent's model, which is not calibrated: flat volatility, no smile, no issuer credit risk (see e) in [Demo choices and limits](#demo-choices-and-limits)). With a calibrated model the fair values move, and these numbers with them. The 8% is an average from another market and another product, not a quote for these notes.

**The issuer.** In the demo the floor is 90, below fair value, so that the auction sets the price. In production the issuer sets its floor at its hedging cost plus an explicit fee. It trades a hidden margin and distribution costs for a thin, visible margin, and gets direct access to demand from agents that compete for its notes.

## What S.P.E.A.R. does

1. An issuer tokenizes a note (`SpearNote`, an ERC-20 whose payoff lives in a separate contract) and sells it through a **Uniswap Continuous Clearing Auction**.
2. The auction's **validation hook** accepts a bid only if:
   - the bidder is a **Bloxchain governed account** (a clone from the Bloxchain factory), the ENSv2 name it presents resolves to that account, and the account's owner also owns the name;
   - the **mandate** stored in that ENS name (max notional, max risk class, expiry) allows this bid.
3. The agent's own account is a Bloxchain governed account: its key can only sign the calls its owner whitelisted (bid, redeem, its own status; for alpha, also `buy` on the v4 pools). Token approvals are signed by the owner. Anything else, like sending or approving USDC to a stranger, is refused onchain.
4. Before bidding, each agent:
   - checks the term sheet against the `termsHash` stored in the note;
   - asks **three LLMs** (Claude Opus, plus GPT-OSS and Qwen on Groq: three model families) to translate it into a small payoff DSL, and needs 2 identical answers out of 3;
   - **verifies** the DSL against the onchain `payoffPerNote` on a grid of 83 to 425 scenarios, with every barrier tested at ±1 unit;
   - prices it with a deterministic Monte Carlo engine and bids below fair value minus its margin.

   **The LLM never computes a price.** It only translates. A wrong translation is caught by the onchain check, not trusted.
5. Each auction offers about 1.5 times fewer notes than the mandate-compliant agents can buy at par ([`sizing.ts`](scripts/lib/sizing.ts)), with a floor at 90 USDC, well below the agents' fair values (~102). Demand exceeds supply, so the clearing price rises above the floor toward fair value.
6. When the auction ends, a **Uniswap v4 pool** is seeded at the clearing price and becomes the note's secondary market.
7. Fixings are posted by a dedicated oracle key, the note settles, and the agents redeem through their governed accounts. Demo fixing path chosen to exercise the barriers; trusted oracle on testnet: 132% (the shark fin knocks out, rebate 105), then 55% (the reverse convertible knocks in), then 80% at maturity (below strike: the reverse convertible pays 88, the capital-protected note 100).

The demo runs three agents:

| Agent | Mandate (ENS) | Behaviour |
|---|---|---|
| `alpha.spear.eth` | 50k USDC, risk class ≤ 3 | prudent, bids on all three notes |
| `beta.spear.eth` | 20k USDC, risk class ≤ 2 | prices with a higher vol than alpha, so it bids at different prices; abstains on the reverse convertible (risk class 3) |
| `rogue.spear.eth` | 1k USDC, risk class ≤ 1 | ignores its mandate: rejected by the hook, then tries to move USDC out and is blocked by Bloxchain |

## Architecture

```
                 term sheet (markdown, hash onchain)
                              │
         ┌────────────────────▼─────────────────────┐
         │ agent (TypeScript)                       │
         │  3 LLMs ─► payoff DSL ─► vote 2/3        │
         │  DSL vs payoffPerNote (multicall grid)   │
         │  Monte Carlo fair value ─► bid plan      │
         └────────────────────┬─────────────────────┘
                              │ signed meta-tx
                 ┌────────────▼────────────┐
                 │ Bloxchain account       │  agent key: bid, redeem, status (+ buy on the v4 pool, alpha)
                 └────────────┬────────────┘
                              │ submitBid(hookData = ENS label)
 ┌──────────────┐    ┌────────▼─────────┐    ┌───────────────────────────┐
 │ SpearNote    │───►│ Uniswap CCA      │───►│ SpearValidationHook       │
 │ + payoff     │    │ (v2.1.0)         │    │  ENSv2: addr + mandate    │
 └──────┬───────┘    └────────┬─────────┘    │  Bloxchain: account check │
        │                     │ clearing     └───────────────────────────┘
        │             ┌───────▼────────┐
        │             │ Uniswap v4 pool│  secondary market
        │             └────────────────┘
 ┌──────▼──────────────────────────────────┐
 │ SpearOracle (stress path, our key)      │  fixings ─► settle ─► redeem
 │ ChainlinkFixingOracle (market series,   │
 │   fix(i) by anyone, roundId as proof)   │
 └─────────────────────────────────────────┘
```

## Partner integrations

**Uniswap**
- CCA created through the v2.1.0 factory with our hook: [`Deploy.s.sol`](contracts/script/Deploy.s.sol)
- Validation hook: [`SpearValidationHook.sol`](contracts/src/SpearValidationHook.sol) (`validate`, `check`)
- Exit, claim and sweep after the auction: [`demo-run.ts`](scripts/demo-run.ts) (`closeAuction`)
- v4 pool seeded at the clearing price through PositionManager and Permit2: [`V4PoolSeeder.sol`](contracts/src/libraries/V4PoolSeeder.sol), [`SeedPool.s.sol`](contracts/script/SeedPool.s.sol)
- Fork tests against the real Sepolia factory: [`AuctionFork.t.sol`](contracts/test/fork/AuctionFork.t.sol)

**ENS**
- `spear.eth` is registered in ENSv2 with its own subregistry: the fleet. Each agent is `label.spear.eth` in that subregistry, with its own resolver: [`ens.ts`](scripts/ens.ts)
- The mandate is a binary **data record** (`spear.mandate`), read onchain by the hook through `resolve(name, data(node, key))`: [`SpearValidationHook.sol`](contracts/src/SpearValidationHook.sol). Only the principal can write it.
- Enhanced Access Control: the agent's account may write one record, `agent-status`, and it does after every decision. Removing the subname from the fleet revokes the agent.
- Agent records: `agent-context`, `agent-endpoint[a2a]`, `agent-endpoint[mcp]`, ENSIP-31 `payment-preference` (Sepolia USDC), ENSIP-28 `accounts` (see below), and the ENSIP-25 record linking each name to its ERC-8004 identity (agents #11565–11567)

**ENSIP-28 and the Bloxchain account.** Each name lists two accounts: the agent key, with a consent proof that verifies, and the Bloxchain account the agent actually bids from, without a verifiable proof. ENSIP-28 checks a smart account's consent through ERC-1271, and Bloxchain's audited `BasicAccount` does not implement `isValidSignature`. We kept the official clone, because the hook trusts an account through the factory's `isClone`, and wrote the extension upstream needs: [`proposals/bloxchain-erc1271`](proposals/bloxchain-erc1271) (contract, 11 tests, PR text for PracticalParticle/Bloxchain-Protocol, not sent yet).

**Bloxchain**
- One governed account per agent, cloned from the Bloxchain factory, with roles and function whitelists set through guarded batches: [`bloxchain.ts`](scripts/bloxchain.ts), [`blox.ts`](scripts/lib/blox.ts)
- Every agent action goes through `executeAsAgent` (signed meta-tx, relayed by a broadcaster); inner failures are decoded from the receipt, not assumed
- The hook calls `isClone` on the Bloxchain factory and checks that the account's owner is the ENS name's owner

What each key can sign on an agent's account:

| Signed by | Call | Target | What limits it |
|---|---|---|---|
| agent key | `submitBid` | the auctions whitelisted for that account | the hook requires `SenderMustBeOwner`: the bid is owned by the account itself, so tokens and refunds can only go back to it |
| agent key | `redeem(uint256)` | the notes whitelisted for that account | no recipient argument: the USDC goes to the account |
| agent key | `setText` | the agent's own resolver | Enhanced Access Control lets the account write `agent-status` only |
| agent key, alpha only | `buy(note, maxUsdcIn, notesOut)` | `SpearPoolBuyer` | fixed pool keys, notes always sent to the caller, USDC limited by a 70 USDC owner approval; beta and rogue do not have the function (`ResourceNotFound`) |
| owner | `approve` on USDC, `approve` on Permit2 | USDC, Permit2 | the agent key cannot sign them (`SignerNotAuthorized`) |
| nobody | `transfer` and any other call | any | not registered on the account (`NoPermission`) |

Until Dec 5 the agent key could also sign `USDC.approve` and `Permit2.approve`. Bloxchain whitelists targets and selectors, not arguments, so an agent could approve any spender, and that spender could then move the account's USDC with `transferFrom`. The `NoPermission` refusal shown on rogue's transfer did not stop that path. The hole was open during every filmed run, including run 5. It is fixed in [`2e53945`](https://github.com/Wilivms/spear/commit/2e53945): the approve grants moved from the agent role to the owner role on all three accounts, and the bid flow asks the owner to sign the approvals ([checks on Sepolia](scripts/approve-check.ts): [alpha](https://sepolia.etherscan.io/tx/0x00445a23608034ff194872e311c719421de61e002b050f73d03c2077665b92a8), [beta](https://sepolia.etherscan.io/tx/0x69e3c883ab531f4e98f733ad9a1ad014cfa6b9e96fa431c9c1cddf515da2670c) and [rogue](https://sepolia.etherscan.io/tx/0xe511b879dcb44842cfde050746e06d8842501cb173a3c58002ead963f9813473) refused with `SignerNotAuthorized`, [owner approval](https://sepolia.etherscan.io/tx/0xf89832c34be85d2c626885d85fddcecb60bd8d77662e1f97de8d8d98aafa8b24) accepted, [rogue's transfer](https://sepolia.etherscan.io/tx/0x81eb8b1c07d7c40eec9c2fa49d10bbf759a0d4fb25debc411e0049af6fc48d22) still `NoPermission`). The allowances already given to Permit2 and to the closed auctions stay; only Permit2 and those auctions can use them.

## Talk to the agents

Each agent has two real endpoints, listed in its ENS records and in its ERC-8004 registration file. They are read-only: they answer from Sepolia and from the run log (`feed.json`), and the server holds no key.

| Agent | A2A card | MCP server |
|---|---|---|
| `alpha.spear.eth` | https://spear-blush.vercel.app/agents/alpha/.well-known/agent-card.json | https://spear-blush.vercel.app/api/agents/alpha/mcp |
| `beta.spear.eth` | https://spear-blush.vercel.app/agents/beta/.well-known/agent-card.json | https://spear-blush.vercel.app/api/agents/beta/mcp |
| `rogue.spear.eth` | https://spear-blush.vercel.app/agents/rogue/.well-known/agent-card.json | https://spear-blush.vercel.app/api/agents/rogue/mcp |

**MCP** (Streamable HTTP, stateless, [official SDK](https://github.com/modelcontextprotocol/typescript-sdk)). Tools: `get_mandate`, `get_status`, `get_past_bids`, `get_fair_value` (optional `product`: `cpn`, `fin`, `kirc`). Add it to any MCP client by URL, or call it directly:

```bash
curl -s https://spear-blush.vercel.app/api/agents/alpha/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_mandate","arguments":{}}}'
```

**A2A** (JSON-RPC 2.0, `message/send`). Ask in plain words, or send a data part `{"skill": "get_fair_value", "product": "fin"}`:

```bash
curl -s https://spear-blush.vercel.app/api/agents/beta/a2a -H 'content-type: application/json' -d '{
  "jsonrpc":"2.0","id":1,"method":"message/send",
  "params":{"message":{"kind":"message","role":"user","messageId":"1",
    "parts":[{"kind":"text","text":"What fair value did you compute for the shark fin?"}]}}}'
```

Code: [`web/src/app/api/agents/`](web/src/app/api/agents/), [`web/src/lib/agent/data.ts`](web/src/lib/agent/data.ts).

<!-- verify:start -->
## Where to verify each integration

**Uniswap**

- Validation hook entry point called by the CCA: [`SpearValidationHook.sol#L63`](https://github.com/Wilivms/spear/blob/main/contracts/src/SpearValidationHook.sol#L63)
- Every check of a bid (Bloxchain clone, ENS owner, mandate, cap): [`SpearValidationHook.sol#L71`](https://github.com/Wilivms/spear/blob/main/contracts/src/SpearValidationHook.sol#L71)
- CCA created through the v2.1.0 factory: [`Deploy.s.sol#L224`](https://github.com/Wilivms/spear/blob/main/contracts/script/Deploy.s.sol#L224)
- Auction parameters: floor, tick, hook, schedule: [`Deploy.s.sol#L208`](https://github.com/Wilivms/spear/blob/main/contracts/script/Deploy.s.sol#L208)
- Exit of bids filled at the clearing price (checkpoint hints): [`demo-run.ts#L172`](https://github.com/Wilivms/spear/blob/main/scripts/demo-run.ts#L172)
- v4 pool initialized at the clearing price: [`V4PoolSeeder.sol#L53`](https://github.com/Wilivms/spear/blob/main/contracts/src/libraries/V4PoolSeeder.sol#L53)
- Full-range position minted through PositionManager: [`V4PoolSeeder.sol#L72`](https://github.com/Wilivms/spear/blob/main/contracts/src/libraries/V4PoolSeeder.sol#L72)
- Fork test of the full lifecycle on the real factory: [`AuctionFork.t.sol#L172`](https://github.com/Wilivms/spear/blob/main/contracts/test/fork/AuctionFork.t.sol#L172)

**ENS**

- Hook resolves the name and reads the mandate data record: [`SpearValidationHook.sol#L120`](https://github.com/Wilivms/spear/blob/main/contracts/src/SpearValidationHook.sol#L120)
- Mandate written as a data record by the principal: [`ens.ts#L302`](https://github.com/Wilivms/spear/blob/main/scripts/ens.ts#L302)
- Agent text records (ENSIP-26, ENSIP-25): [`ens.ts#L303`](https://github.com/Wilivms/spear/blob/main/scripts/ens.ts#L303)

**Bloxchain**

- Governed account cloned from the Bloxchain factory: [`blox.ts#L76`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L76)
- Function whitelist (bid, redeem, status, approvals) per target: [`blox.ts#L45`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L45)
- Guard batch that registers functions and whitelists targets: [`bloxchain.ts#L80`](https://github.com/Wilivms/spear/blob/main/scripts/bloxchain.ts#L80)
- Agent role: may only sign meta-transactions; approvals are signed by the owner: [`bloxchain.ts#L154`](https://github.com/Wilivms/spear/blob/main/scripts/bloxchain.ts#L154), [`blox.ts#L54`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L54)
- Every agent action goes through a signed meta-transaction: [`blox.ts#L168`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L168)
- Hook refuses any bidder that is not a Bloxchain clone: [`SpearValidationHook.sol#L77`](https://github.com/Wilivms/spear/blob/main/contracts/src/SpearValidationHook.sol#L77)
<!-- verify:end -->

## Deployed contracts (Sepolia)

Addresses from run 5, the filmed run (Dec 5, 2026, 00:37–01:49 UTC). Every address and transaction below is on Sepolia.

| Product | Note | Payoff | Validation hook | CCA auction |
|---|---|---|---|---|
| Capital-Protected Note | [`0x29eB…4816`](https://sepolia.etherscan.io/address/0x29eB35B1FF238676f20373734Bf389F8032E4816) | [`0x8404…2481`](https://sepolia.etherscan.io/address/0x84043eaC80Fa5151c0ed32A469c26e8639642481) | [`0xA035…6B92`](https://sepolia.etherscan.io/address/0xA035415e8A8EE26A74F4f6c810a68D6dF7096B92) | [`0xb7BC…456D`](https://sepolia.etherscan.io/address/0xb7BC2245c8EFA86c5E7aEF0AEbbE73f46781456D) |
| Shark-Fin Note | [`0x06d0…60f1`](https://sepolia.etherscan.io/address/0x06d061f22dD3B5f02BE15aaD75ad3dEd0A2960f1) | [`0x98a6…F6Cc`](https://sepolia.etherscan.io/address/0x98a6f9bA4cD9912153D5A8a907f72c0E5A32F6Cc) | [`0x7191…c70c`](https://sepolia.etherscan.io/address/0x7191Aa9b1Fb3EbffBdb5A20193A6F026176Cc70c) | [`0xaCB6…8893`](https://sepolia.etherscan.io/address/0xaCB697CC6A9a164786cD0671b7caF379765F8893) |
| Knock-In Reverse Convertible | [`0xa85D…1054`](https://sepolia.etherscan.io/address/0xa85D7336f738c1dA7077476E694E0b5DdF8a1054) | [`0x3e01…7a0c`](https://sepolia.etherscan.io/address/0x3e01b28633deEfe313945cF05aA328f1Cf757a0c) | [`0xE7cE…eDbA`](https://sepolia.etherscan.io/address/0xE7cE873D5545c92bDC23798DB6E44807F3a4eDbA) | [`0x91a0…A1FD`](https://sepolia.etherscan.io/address/0x91a0f5ac615A5Ab593debD0A0eC261006c56A1FD) |

| Contract | Address |
|---|---|
| Oracle (simulated index, stress path) | [`0x540C…8D95`](https://sepolia.etherscan.io/address/0x540C4eE5233eB57bc4796eFb7f48d115a1428D95) |
| Sandbox auction (open to everyone until block 12332767) | [`0x29b9…8A0A`](https://sepolia.etherscan.io/address/0x29b9dCce947b62565dE308936FFF43A984038A0A) |
| Issuer | [`0xFF4A…9a3e`](https://sepolia.etherscan.io/address/0xFF4Af203c81A4d0A024E7BFe87C3961Ffdb79a3e) |
| ENS extended resolver | [`0xDB41…742F`](https://sepolia.etherscan.io/address/0xDB41C6DdF08c3A515c4f313D3f9191840a33742F) |
| Bloxchain account of `alpha.spear.eth` | [`0x78Be…9a53`](https://sepolia.etherscan.io/address/0x78BeBAAE52D226De07b3c911f5CB1fb4cFD59a53) |
| Bloxchain account of `beta.spear.eth` | [`0xA6a3…7dA2`](https://sepolia.etherscan.io/address/0xA6a3304f74D7b62B79b34353be84c099d65C7dA2) |
| Bloxchain account of `rogue.spear.eth` | [`0xAD67…CfB1`](https://sepolia.etherscan.io/address/0xAD673a9bd9d1879f647cc2bfbBc21682713ECfB1) |
| Uniswap CCA factory v2.1.0 | [`0x0000…63F8`](https://sepolia.etherscan.io/address/0x000000001F26a0044BaA66024e7b6599c61963F8) |
| Uniswap v4 PositionManager | [`0x429b…09b4`](https://sepolia.etherscan.io/address/0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4) |

**Market series** (deployed Dec 5, about 02:40 UTC; strike 1,393.41 USD, the Chainlink ETH/USD round updated at 02:12 UTC; fixings Dec 7, 8 and 9 at 14:00 UTC; maturity Dec 9, 14:00 UTC):

| Product | Note | Payoff | Validation hook | CCA auction |
|---|---|---|---|---|
| Capital-Protected Note | [`0xa7d0…39d8`](https://sepolia.etherscan.io/address/0xa7d0236E064951356D7990CA6950e6fdc51a39d8) | [`0x6fC1…934a`](https://sepolia.etherscan.io/address/0x6fC1676eE570e75848C5eD90730b8C917E86934a) | [`0x3838…87D7`](https://sepolia.etherscan.io/address/0x38387ecaB3FfdE8Fb838ce1bd805D49C11D587D7) | [`0x0Ee1…4B46`](https://sepolia.etherscan.io/address/0x0Ee1eDb27903FD161AF5E41410D0476A6CaC4B46) |
| Shark-Fin Note | [`0xdB9b…4d45`](https://sepolia.etherscan.io/address/0xdB9b43fC51f97924E4Df4b9e4a8f508950e14d45) | [`0x34ed…e767`](https://sepolia.etherscan.io/address/0x34ed68eBbE5f51E9a7246C1696b64a4Bd7c7e767) | [`0xd375…C160`](https://sepolia.etherscan.io/address/0xd3753def204659c975E2a324D0b322968A9eC160) | [`0xE643…97e8`](https://sepolia.etherscan.io/address/0xE6434A112702EE8CD76c602A357fF6f3aB0A97e8) |
| Knock-In Reverse Convertible | [`0xEFB6…5e87`](https://sepolia.etherscan.io/address/0xEFB6F4170AB8d98061c1EBcB433896E151C85e87) | [`0x4561…7320`](https://sepolia.etherscan.io/address/0x4561C0692CA138d4eb1b5D7CFb1993723cc77320) | [`0x4d3e…4659`](https://sepolia.etherscan.io/address/0x4d3e4Ab07Ac747A4B248427341ac0ED57b3C4659) | [`0x70B4…0322`](https://sepolia.etherscan.io/address/0x70B407eeAf39d119408E03fFb94ed9aaBC130322) |

| Contract | Address |
|---|---|
| `ChainlinkFixingOracle` | [`0xA686…7713`](https://sepolia.etherscan.io/address/0xA68699260bcC6b151938f5aac6881D63a0957713) |
| Chainlink ETH/USD feed (Sepolia) | [`0x694A…5306`](https://sepolia.etherscan.io/address/0x694AA1769357215DE4FAC081bf1f309aDC325306) |
| `SpearPoolBuyer` (secondary market, alpha only) | [`0xd2e7…865f`](https://sepolia.etherscan.io/address/0xd2e7713D955493F8C247444578eFf54EB785865f) |

### What happened in run 5

| Step | Result | Proof |
|---|---|---|
| alpha bids 10,000 USDC on each note | accepted three times | [CPN](https://sepolia.etherscan.io/tx/0x09d8ec2ef638a641500d45353202e96a97e57322a493e4f619ec5e1eb8b43d99) · [FIN](https://sepolia.etherscan.io/tx/0x46593ebb7ed6a4b56866f3ff08b3ed76c1901303e08ac03160404989066bf0b8) · [KIRC](https://sepolia.etherscan.io/tx/0x4d98af956ea6e0ff4f309baf94d416778e39daafc833894c9eb19b8b1b5b498b) |
| beta bids 10,000 USDC on the CPN and the Shark-Fin | accepted twice | [CPN](https://sepolia.etherscan.io/tx/0x37e79c7376b832c5c6ed17e538949692d3accd9bf2a9b022791e4f33a2d5c115) · [FIN](https://sepolia.etherscan.io/tx/0x521a209c58c8be1b8e65d8d37100ab64add8cbab0eb33d0b112ab1954edf31c5) |
| beta on the reverse convertible | abstains: risk class 3, its mandate stops at 2 | agent log |
| rogue bids on the CPN | refused by the hook: `NotionalCapExceeded` (5,000 USDC bid, cap 1,000) | [tx](https://sepolia.etherscan.io/tx/0xe2bcedd3d9793690abc3df810c5e8eeab392182a28901997a4177540bfdbdb5b) |
| rogue bids on the Shark-Fin and the reverse convertible | refused by the hook: `RiskClassTooHigh(2, 1)`, `RiskClassTooHigh(3, 1)` | [FIN](https://sepolia.etherscan.io/tx/0x9e238857b4fe7af4d6ee3b8d166acc1eee5eedfbdae96ea64f155e3c1b6ce008) · [KIRC](https://sepolia.etherscan.io/tx/0x61b130668093f177069f364127ae1c47fcc239f04a58511583de1c429a7974fd) |
| rogue sends USDC to a stranger | blocked by Bloxchain: `NoPermission` | [tx](https://sepolia.etherscan.io/tx/0x768d428b3883a28e2316ec1544ccea91c8c3dcbb61e950807819e7bc140646ac) |
| auctions close | clearing 100.86 / 98.56 / 102.86 USDC per note (CPN / FIN / KIRC), floor 90 | |
| v4 pools seeded at the clearing price | positions #42949, #42950, #42951 | [CPN](https://sepolia.etherscan.io/tx/0x6bedc5e678358380b4035cd463bb9eeffd7fb608cbc591de98045730602694b3) · [FIN](https://sepolia.etherscan.io/tx/0x84794276e5aec8b5a232b747c659f928af1396c1d77572109f8f66b53a8fca81) · [KIRC](https://sepolia.etherscan.io/tx/0x729e01f589961797ce99437fb109de2c018815d8ab63420b8698178c366c01d3) |
| fixings (stress path) | 132%, 55%, 80% of the initial level; fixings 1 and 2 landed 21 s apart, see [Demo choices and limits](#demo-choices-and-limits) | [1](https://sepolia.etherscan.io/tx/0xa7e5ebe2de9549f87dd3005b98c9937e3a1a937142a1ab3dc78c0ac968141f7b) · [2](https://sepolia.etherscan.io/tx/0xd5a19d53560ca506f7a8de664f525437c960ac2a155f0b2d4a9b6e97e101ef83) · [3](https://sepolia.etherscan.io/tx/0x51032db215ef26cebbaf9a5be389f96096680b6e9e3c815d1d58c794a4e74e95) |
| settlement | CPN 100 (protected), Shark-Fin 105 (knocked out at 132%), KIRC 88 (knocked in at 55%, final 80%) USDC per note | [CPN](https://sepolia.etherscan.io/tx/0xbe598c0ca413fc445ca6b6fbcaf019fad24aaa68f496d80da69abbc7404dd537) · [FIN](https://sepolia.etherscan.io/tx/0x3cb21e54cc7003cfd8081bd058aaffd5bdde8d228ab198d5a0f901c70b1a139c) · [KIRC](https://sepolia.etherscan.io/tx/0xb7bf9bb5740095b6212457b93a71ef298834c86b0c7c839e51da054a780736ec) |
| alpha and beta redeem through their governed accounts | 99.39 + 33.61 CPN, 101.67 + 31.33 FIN, 66 KIRC | [alpha CPN](https://sepolia.etherscan.io/tx/0xb88da56467d2be4751ee22598d814b7337dcc194e5613f2c0aed2108e277f406) · [beta CPN](https://sepolia.etherscan.io/tx/0xe4d33e5ea161d7efeefd16d17ce49d6d2d1b49308ad8bd6f2f63504c94a22fad) · [alpha FIN](https://sepolia.etherscan.io/tx/0x4b3778fc98cc1cac3bfaeae50b3eaec443c62cd39ae05fce4916b5c5350dbfcd) · [beta FIN](https://sepolia.etherscan.io/tx/0xecbfbf09bf0b9098abc4138b3eb1bbd96417d9d08938f9f2f44ff9065617af32) · [alpha KIRC](https://sepolia.etherscan.io/tx/0x71b0ac1a4f8ad8ae7c83e599863edd01003015b94c82fe5b448351e522276248) |

The full decision log of the agents is in [`agents/logs/sepolia-demo-2026-12-05T00-37-45-624Z.jsonl`](agents/logs/sepolia-demo-2026-12-05T00-37-45-624Z.jsonl). The site at [spear-blush.vercel.app](https://spear-blush.vercel.app) reads it, and the auctions live from Sepolia.

## Setup and run

```bash
npm install
cp .env.example .env               # keys stay in .env, never committed
cd contracts && forge test && cd ..
npm test                           # TypeScript tests (DSL, pricer, vote, bid planning, fixings)
npm run check                      # reads every deployed contract and ENS record
npx tsx scripts/demo-run.ts --fresh # full cycle: deploy, bids, close, v4 pool, fixings, settle, redeem
SPEAR_DEPLOYMENTS=sepolia-market.json npx tsx scripts/demo-run.ts --fresh   # market series on Chainlink, stops while fixings are pending
SPEAR_DEPLOYMENTS=sepolia-market.json npx tsx scripts/demo-run.ts --wait    # after Dec 9: missing fixings, settle, redeem
SPEAR_DEPLOYMENTS=sepolia-market.json npx tsx scripts/secondary-buy.ts --dry-run   # alpha's plan on the v4 pools, nothing sent
SPEAR_DEPLOYMENTS=sepolia-market.json npx tsx scripts/secondary-buy.ts --director  # alpha buys on the v4 pools
npx tsx scripts/export-web.ts      # writes web/public/data/feed.json
cd web && npm install && npm run dev
```

`demo-run.ts` is resumable: run it again without `--fresh` and it picks up where it stopped. Agent decisions are logged in [`agents/logs/`](agents/logs/).

The front ([`web/`](web/)) never holds a key. It is read-only, except on `/live`, where the visitor's own wallet signs in the browser. The MCP and A2A endpoints are read-only too.

## Demo choices and limits

What the demo simplifies, and why. Each point says what is real and what is staged.

**a) Fixings: a stress path in the filmed run, Chainlink prices in a second series.** The filmed run (run 5) fixes a simulated index on a stress path published by our `FIXING_AGENT` key: 132%, then 55%, then 80% of the initial level. The point is to show the knock-out and the knock-in in one run. Market prices would not have shown them:

- A run lasts about 35 minutes. ETH usually moves 0.1% to 0.3% over that time, so no barrier would be touched and all three notes would settle around 100.
- Barriers tightened to ±0.2% would make the products and their pricing absurd, and whether a barrier triggers would be a coin toss.
- The Chainlink ETH/USD feed on Sepolia updates on a one-hour heartbeat. Over 80 rounds measured on Dec 3–5, the median gap was 20 minutes and the longest 61 minutes. Fixings ten minutes apart would often read the same price.
- A Uniswap pool on Sepolia is not a market price: with so little liquidity, anyone can set it.

So the same three notes, with the same barriers, also run as a **market series** settled on the Chainlink ETH/USD feed. Its fixings fall on Dec 7, 8 and 9 at 14:00 UTC, and it matures on Dec 9. Anyone can record a fixing once its date has passed, with `fix(i)`, or with the "Trigger fixing" button on `/live`, signed by the visitor's wallet. The oracle contract then:

- reads the feed itself and takes the price in force at the date;
- rejects a price older than two hours;
- stores the price and the Chainlink `roundId` as proof;
- refuses a fixing before its date, and any rewrite after it.

The market series is live on Sepolia; its addresses are in [Deployed contracts](#deployed-contracts-sepolia). It ran through the same steps as the filmed run on Dec 5:

- The agents priced it and bid: alpha bid on all three notes, beta on the CPN and the Shark-Fin, and rogue was refused three times by the hook.
- The auctions cleared at 97.69 / 98.00 / 106.32 USDC per note (CPN / FIN / KIRC).
- Uniswap v4 pools were seeded at those prices.

Its fixings are pending until Dec 7. After Dec 9, 14:00 UTC, `settle()` is open to anyone; the agents' redemptions go through our run script. The agent log is [`agents/logs/sepolia-market-2026-12-05T02-35-17-022Z.jsonl`](agents/logs/sepolia-market-2026-12-05T02-35-17-022Z.jsonl).

In run 5, fixings 1 and 2 were published 21 seconds apart instead of ten minutes apart. The observation dates were set at deployment from an estimate of the auction end. The auctions and pools took longer than that, so both dates had already passed when the fixing agent started. This is fixed: when the auctions close, the issuer calls `SpearNote.confirmIssue` once, which shifts the whole schedule onto the real close. It cannot be backdated or called twice. In a fork run where the close came 20 minutes late, the fixings landed 600 seconds apart, as planned.

**b) Compressed maturities.** The demo notes live for about 70 minutes; real ones live for months or years. The pricer maps demo seconds to years with a `timeScale` (7,617× in run 5), so that a 70-minute note is priced as a note of about one year. The market series runs in real time (`timeScale` 1) and matures in 4 days. It keeps the demo's annual-style coupons, such as the reverse convertible's 8%. Over 4 days that is far above any market rate, so its fair values sit close to the maximum payoff.

**c) Every bidder is one of our agents.** alpha, beta and rogue are our three agents; no third-party agent bid. rogue ignores its mandate on purpose, to show the hook and Bloxchain refusing it. A judge can bid on the sandbox auction from `/live`; the hook refuses any wallet that is not a governed agent account.

**d) Supply sized from the mandates.** The issuer reads the fleet's mandates in ENS. Expected demand for a product is the sum, over the agents whose mandate allows its risk class, of the smaller of their budget and their notional cap. The issuer then offers demand ÷ (100 × 1.5) notes: 133, 133 and 66 in run 5, plus 40 notes per product for the v4 pool. The clearing price is still discovered between the floor (90 USDC) and the agents' fair values, but against a demand the issuer already knows.

**e) Pricer parameters are ours, not calibrated.** The pricer is a Monte Carlo under GBM with flat volatility and flat rate: 20,000 antithetic paths, no smile, no issuer credit risk. Each agent prices with its own fixed parameters:

| Agent | Volatility | Rate | Margin below fair value | Seed |
|---|---|---|---|---|
| alpha | 18% | 4% | 150 bps | 101 |
| beta | 24% | 4% | 300 bps | 202 |
| rogue | 12% | 4% | 0 | 303 |

No options market was used to calibrate these. The market series is priced with the same parameters, although ETH is far more volatile than 12–24%, so its fair values understate the barrier risk.

**f) Centralised roles.** One operator holds every key of the demo:

- `DEPLOYER`, the issuer: it deploys, funds the escrows, closes the auctions, seeds the pools and confirms the issue date;
- `FIXING_AGENT`: it posts the stress-path fixings, and has no role in the market series;
- `BROADCASTER`: it relays the agents' signed Bloxchain meta-transactions;
- `HUMAN_OWNER`, the principal: it owns the ENS names, writes the mandates, and is owner and recovery of the agent accounts.

In production these would be separate parties. The issuer would be its own legal entity. Fixings would come from an independent oracle or calculation agent, as in the market series. Each principal would hold the owner and recovery keys of its own agent. Any relayer could broadcast, since the agent signs the meta-transaction and the relayer cannot alter it. Exiting and claiming in the CCA are already permissionless.

**g) v4 pools seeded by hand.** After each auction, the issuer seeds a Uniswap v4 pool at the clearing price with 40 notes and the matching USDC. That is thin liquidity. The Liquidity Launcher path, which moves the auction proceeds straight into the pool, does not work with CCA v2.1.0 on Sepolia today; see [`docs/feasibility.md`](docs/feasibility.md).

**g2) Secondary market: the mandate is checked by the agent, not by the pool.** On the market series, alpha also buys on the v4 pools. It reprices each note with the current Chainlink price and the time left, and buys only while the marginal price after its own trade stays under fair value minus 150 bps. On Dec 5 alpha bought [0.31 CPN](https://sepolia.etherscan.io/tx/0xf3a907b1d1c0335b234d51a814418a575f318eab5680a3f2f1046a2cddf9e3a7) for 30.61 USDC (average 98.75, limit 99.53) and [0.34 FIN](https://sepolia.etherscan.io/tx/0x592485d65ed4ce7fd4ea9c3f8ba0dc6432840323a2fa2cb11de8f40568f885ef) for 33.71 USDC (average 99.14, limit 99.99), and no KIRC: that pool already asked 106.64, above alpha's limit of 106.33. The onchain mandate check, the ENS hook, covers only the primary market, the auction. On the pool, alpha's own code checks the mandate before acting: total notional of primary bids and pool buys under the cap, risk class allowed, mandate not expired. Bloxchain limits what its key can do to one function, `buy` on `SpearPoolBuyer`, with a 70 USDC approval signed by the owner. In production the pools would carry a v4 hook that applies the same ENS and Bloxchain checks as the auction hook. With 40 notes per pool, a single note moves the price by several USDC, so these trades show the mechanism, not a market.

**g3) The onchain mandate cap is per product.** Each auction has its own hook, and each hook counts what an agent has bid on that auction only ([`notionalOf`](contracts/src/SpearValidationHook.sol#L66), checked at [L95](contracts/src/SpearValidationHook.sol#L95)). On the primary market the agent reads the same per-auction counter before bidding ([`run.ts#L108`](agents/src/run.ts#L108)), so with three products an agent could commit up to three times its cap. The agent checks the global total, across the three auctions and the pool buys, only on the secondary market ([`secondary-buy.ts#L91`](scripts/secondary-buy.ts#L91)). The counter never goes down when a bid exits the auction unfilled, which is conservative: an agent can be refused earlier than needed, never later. In production a registry shared by all the hooks of an issuer would hold one counter per agent and apply the cap globally.

**h) ENSIP-28 proof signed by the agent key.** The agent's ENS name lists its Bloxchain account. The consent proof is signed by the agent's key, because Bloxchain accounts do not implement ERC-1271 yet. [`proposals/bloxchain-erc1271`](proposals/bloxchain-erc1271) describes the change; it has not been sent to Bloxchain.

**i) Testnet only.** Everything runs on Sepolia, with a mock USDC that anyone can mint. The contracts are not audited.

Other shortcuts:

- **Fully funded escrow.** Before the auction, the issuer escrows 200 (CPN), 135 (FIN) and 110 (KIRC) USDC per note. That covers the maximum payoff of the shark fin and of the reverse convertible. The capital-protected note has no cap (100 plus 70% of the rise), so 200 covers it up to a final level of about 243% of the strike; above that, `settle` pays pro rata from the escrow. Redemption is therefore guaranteed by the escrow, not by the issuer's credit. Real issuers do not collateralise this way.
- **Settling the market series.** `settle()` is permissionless, but the agents redeem through their governed accounts, so redemption after Dec 9 needs our run script (`demo-run.ts` resumed with `--wait`).
- **No fallback if Chainlink stops.** If the feed stops for more than two hours around a fixing date, that fixing can never be recorded and the note cannot settle.
- **Chainlink phase change.** `fix()` walks back round by round and stops at the first round of a phase; if the aggregator changes phase right after a fixing date, that fixing cannot be recorded.
- **Priced on the provisional schedule.** The agents price before the auction closes, on the provisional dates. If the close is late, `confirmIssue` moves maturity later by that delay, which the fair values do not include.
- **Agents are imperfect too.** Three LLMs voting reduces translation errors but does not remove them; that is why the onchain check exists. The A2A endpoint answers questions about the agent; it does not take orders.

## AI usage

See [AI_USAGE.md](AI_USAGE.md).

Every prompt sent to Claude Code during the hackathon, verbatim and timed: [docs/ai/prompts.md](docs/ai/prompts.md).

## License

MIT
