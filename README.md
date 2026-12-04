# 🔱 S.P.E.A.R.

**Structured Products Exchange for Agents with Rules**

> In ancient Rome, public auctions were held *sub hasta*: "under the spear". A spear planted in the ground marked an official sale, held under public authority. S.P.E.A.R. brings that idea onchain: an official auction for structured products, where only identified agents acting under a mandate may bid.

Built solo for [ETHGlobal Agentic Markets 2026](https://ethglobal.com/events/agenticmarkets), on Sepolia.

## For judges: try it in 2 minutes

With any Sepolia wallet and a little Sepolia ETH for gas, on [spear-blush.vercel.app/live](https://spear-blush.vercel.app/live):

1. Connect the wallet, mint test USDC (a free mock), approve Permit2 and allow the auction.
2. Bid on the **sandbox auction**, open to everyone until block 12332767 (about Dec 13). Simulate first: the page shows the validation hook's refusal and the reason in plain words (`NotBloxchainAccount`: your wallet is not a governed agent account). Send it anyway to see the revert onchain.
3. Read the **fleet board**: the last `agent-status` each agent wrote to its ENS name, with the transaction.
4. Read an **agent passport**: the ENS records the hook checks (mandate, account, owner, ERC-8004 identity, A2A and MCP endpoints).
5. On the [home page](https://spear-blush.vercel.app), read the full cycle already played onchain: bids accepted and refused, clearing prices, fixings, knock-out and knock-in, settlements and redemptions, each with its Etherscan link. The same run is summarised in [What happened in that run](#what-happened-in-that-run).

What a judge cannot do: watch an auction run live, or rerun the full cycle. A run needs the issuer, broadcaster and fixing keys and API keys for three LLMs, held by the operator of the agents, as for any agent acting under a mandate. The demo video shows the live run; every transaction it shows is on Sepolia.

## The problem

Retail structured products (capital-protected notes, reverse convertibles, shark fins) are sold at prices nobody can check. Studies of issuer pricing find a systematic markup over fair value, there is no real secondary market, and access depends on whether a distributor decides the buyer "understands" the product.

Letting AI agents buy them does not fix this by itself. An agent can misread a term sheet, hallucinate a price, or simply ignore what its owner allowed it to do.

## What S.P.E.A.R. does

1. An issuer tokenizes a note (`SpearNote`, an ERC-20 whose payoff lives in a separate contract) and sells it through a **Uniswap Continuous Clearing Auction**.
2. The auction's **validation hook** accepts a bid only if:
   - the bidder is a **Bloxchain governed account** (a clone from the Bloxchain factory), the ENSv2 name it presents resolves to that account, and the account's owner also owns the name;
   - the **mandate** stored in that ENS name (max notional, max risk class, expiry) allows this bid.
3. The agent's own account is a Bloxchain governed account: its key can only call the functions its owner whitelisted (approve, bid, redeem). Anything else, like sending USDC to a stranger, is refused onchain.
4. Before bidding, each agent:
   - checks the term sheet against the `termsHash` stored in the note;
   - asks **three LLMs** (Claude Opus, plus GPT-OSS and Qwen on Groq: three model families) to translate it into a small payoff DSL, and needs 2 identical answers out of 3;
   - **verifies** the DSL against the onchain `payoffPerNote` on a grid of 83 to 425 scenarios, with every barrier tested at ±1 unit;
   - prices it with a deterministic Monte Carlo engine and bids below fair value minus its margin.

   **The LLM never computes a price.** It only translates. A wrong translation is caught by the onchain check, not trusted.
5. Each auction offers about 2.5 times fewer notes than the mandate-compliant agents can buy at par ([`sizing.ts`](scripts/lib/sizing.ts)), with a floor at 90 USDC, well below the agents' fair values (~102). Demand exceeds supply, so the clearing price rises above the floor toward fair value.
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
                 │ Bloxchain account       │  whitelist: approve, bid, redeem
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
 ┌──────▼───────┐
 │ SpearOracle  │  fixings ─► settle ─► redeem
 └──────────────┘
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
- CCA created through the v2.1.0 factory: [`Deploy.s.sol#L192`](https://github.com/Wilivms/spear/blob/main/contracts/script/Deploy.s.sol#L192)
- Auction parameters: floor, tick, hook, schedule: [`Deploy.s.sol#L176`](https://github.com/Wilivms/spear/blob/main/contracts/script/Deploy.s.sol#L176)
- Exit of bids filled at the clearing price (checkpoint hints): [`demo-run.ts#L105`](https://github.com/Wilivms/spear/blob/main/scripts/demo-run.ts#L105)
- v4 pool initialized at the clearing price: [`V4PoolSeeder.sol#L53`](https://github.com/Wilivms/spear/blob/main/contracts/src/libraries/V4PoolSeeder.sol#L53)
- Full-range position minted through PositionManager: [`V4PoolSeeder.sol#L72`](https://github.com/Wilivms/spear/blob/main/contracts/src/libraries/V4PoolSeeder.sol#L72)
- Fork test of the full lifecycle on the real factory: [`AuctionFork.t.sol#L232`](https://github.com/Wilivms/spear/blob/main/contracts/test/fork/AuctionFork.t.sol#L232)

**ENS**

- Hook resolves the name and reads the mandate data record: [`SpearValidationHook.sol#L120`](https://github.com/Wilivms/spear/blob/main/contracts/src/SpearValidationHook.sol#L120)
- Mandate written as a data record by the principal: [`ens.ts#L340`](https://github.com/Wilivms/spear/blob/main/scripts/ens.ts#L340)
- Agent text records (ENSIP-26, ENSIP-25): [`ens.ts#L342`](https://github.com/Wilivms/spear/blob/main/scripts/ens.ts#L342)

**Bloxchain**

- Governed account cloned from the Bloxchain factory: [`blox.ts#L73`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L73)
- Function whitelist (approve, bid, redeem) per target: [`blox.ts#L45`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L45)
- Guard batch that registers functions and whitelists targets: [`bloxchain.ts#L74`](https://github.com/Wilivms/spear/blob/main/scripts/bloxchain.ts#L74)
- Agent role: may only sign meta-transactions: [`bloxchain.ts#L111`](https://github.com/Wilivms/spear/blob/main/scripts/bloxchain.ts#L111)
- Every agent action goes through a signed meta-transaction: [`blox.ts#L163`](https://github.com/Wilivms/spear/blob/main/scripts/lib/blox.ts#L163)
- Hook refuses any bidder that is not a Bloxchain clone: [`SpearValidationHook.sol#L77`](https://github.com/Wilivms/spear/blob/main/contracts/src/SpearValidationHook.sol#L77)
<!-- verify:end -->

## Deployed contracts (Sepolia)

Addresses from the last full demo run (Dec 4, 2026). Every address and transaction below is on Sepolia.

| Product | Note | Payoff | Validation hook | CCA auction |
|---|---|---|---|---|
| Capital-Protected Note | [`0xE3ee…a676`](https://sepolia.etherscan.io/address/0xE3ee7FD7D94A9fA257ec858633de108b12AAa676) | [`0x9291…8653`](https://sepolia.etherscan.io/address/0x9291E411596422d242BA729194568A4C1f108653) | [`0xDB05…9544`](https://sepolia.etherscan.io/address/0xDB05c4dFEc79AC0702b662cff4D34C32eBd09544) | [`0x16F4…2bBe`](https://sepolia.etherscan.io/address/0x16F44B46af3f1a55A52373828B257B7BEA6B2bBe) |
| Shark-Fin Note | [`0x058a…37FE`](https://sepolia.etherscan.io/address/0x058ae806D331D48214Aa04CC526E75D5DCB037FE) | [`0x55B6…C035`](https://sepolia.etherscan.io/address/0x55B60e4fd9a3Da0674949B790d4e1d1f3495C035) | [`0x729c…a998`](https://sepolia.etherscan.io/address/0x729cCbdB2C348aBE3f3838A0655ECefd2e49a998) | [`0xAA90…9593`](https://sepolia.etherscan.io/address/0xAA90Db3501c9B1c75c8184a00b36079E7D399593) |
| Knock-In Reverse Convertible | [`0x535F…608a`](https://sepolia.etherscan.io/address/0x535Fe00E1bc0D8Fb2Bf6A9458b713965E5c3608a) | [`0x10f2…BFa4`](https://sepolia.etherscan.io/address/0x10f231033Dfc915bd606181C38e9889F327fBFa4) | [`0x4d55…5fa3`](https://sepolia.etherscan.io/address/0x4d55A7a1C45F7Ec6687a7378231a129642cC5fa3) | [`0xD084…FA4E`](https://sepolia.etherscan.io/address/0xD08447409879716fA1127c99d88b85380D25FA4E) |

| Contract | Address |
|---|---|
| Oracle (simulated index) | [`0x13fc…A753`](https://sepolia.etherscan.io/address/0x13fc6507A12762984a19B168973E012a71eeA753) |
| Issuer | [`0xFF4A…9a3e`](https://sepolia.etherscan.io/address/0xFF4Af203c81A4d0A024E7BFe87C3961Ffdb79a3e) |
| ENS extended resolver | [`0xDB41…742F`](https://sepolia.etherscan.io/address/0xDB41C6DdF08c3A515c4f313D3f9191840a33742F) |
| Bloxchain account of `alpha.spear.eth` | [`0x78Be…9a53`](https://sepolia.etherscan.io/address/0x78BeBAAE52D226De07b3c911f5CB1fb4cFD59a53) |
| Bloxchain account of `beta.spear.eth` | [`0xA6a3…7dA2`](https://sepolia.etherscan.io/address/0xA6a3304f74D7b62B79b34353be84c099d65C7dA2) |
| Bloxchain account of `rogue.spear.eth` | [`0xAD67…CfB1`](https://sepolia.etherscan.io/address/0xAD673a9bd9d1879f647cc2bfbBc21682713ECfB1) |
| Uniswap CCA factory v2.1.0 | [`0x0000…63F8`](https://sepolia.etherscan.io/address/0x000000001F26a0044BaA66024e7b6599c61963F8) |
| Uniswap v4 PositionManager | [`0x429b…09b4`](https://sepolia.etherscan.io/address/0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4) |

### What happened in that run

| Step | Result | Proof |
|---|---|---|
| alpha bids on the CPN | accepted | [tx](https://sepolia.etherscan.io/tx/0x9197970d4c4ed5e5a0d68bf50b1440d4a2fcb7956c2a1b9c2d0ea574a78c5a24) |
| rogue bids on the CPN | rejected by the hook: `NotionalCapExceeded` | [tx](https://sepolia.etherscan.io/tx/0xde972a70b0351454790f9855266e9541c30fafcda997d78a16cbebf8b5cf0a8c) |
| rogue bids on the Shark-Fin | rejected by the hook: `RiskClassTooHigh(2, 1)` | [tx](https://sepolia.etherscan.io/tx/0xcfa065ecca7eff46dfdabeb51b78f2d8a3b2aa7434af811215243f80b33e53d1) |
| rogue sends USDC to a stranger | blocked by Bloxchain: `NoPermission` | [tx](https://sepolia.etherscan.io/tx/0x63363b9dd7e77cb249e0473e5500430d1c5a7c436253cd70ad549df24ede8764) |
| beta bids on the CPN and the Shark-Fin | outbid: its max price was not above the clearing price | agent log |
| beta on the reverse convertible | abstains: risk class 3, its mandate stops at 2 | agent log |
| auctions close | clearing 100 / 100 / 102 USDC per note, floor 90 | |
| v4 pools seeded at the clearing price | positions #42920, #42921, #42922 | |
| settlement | 100 / 100 / 108 USDC per note | [KIRC settle](https://sepolia.etherscan.io/tx/0xf1a70d1ad4154baf813105597bfa00428fd0be06567c08a10dcc36e6568c2578) |
| alpha redeems through its governed account | 112 + 112 + 80 notes | [KIRC redeem](https://sepolia.etherscan.io/tx/0x83561f38e633473a5977a55ceaaa0f269622014ea3177717eafae9280858dd05) |

The full decision log of the agents is in [`agents/logs/sepolia-demo-2026-12-04T08-40-24-095Z.jsonl`](agents/logs/sepolia-demo-2026-12-04T08-40-24-095Z.jsonl). The site at [spear-blush.vercel.app](https://spear-blush.vercel.app) reads it, and the auctions live from Sepolia.

## Setup and run

```bash
npm install
cp .env.example .env               # keys stay in .env, never committed
cd contracts && forge test && cd ..
npm test                           # TypeScript tests (DSL, pricer, vote, bid planning, fixings)
npm run check                      # reads every deployed contract and ENS record
npx tsx scripts/demo-run.ts --fresh # full cycle: deploy, bids, close, v4 pool, fixings, settle, redeem
npx tsx scripts/export-web.ts      # writes web/public/data/feed.json
cd web && npm install && npm run dev
```

`demo-run.ts` is resumable: run it again without `--fresh` and it picks up where it stopped. Agent decisions are logged in [`agents/logs/`](agents/logs/).

The front ([`web/`](web/)) never holds a key. It is read-only, except on `/live`, where the visitor's own wallet signs in the browser. The MCP and A2A endpoints are read-only too.

## Limits

- **The underlying is simulated.** The demo fixing path is chosen to exercise the barriers (`--random-path` uses a seeded GBM path instead) and is posted by our own oracle key: a trusted oracle on testnet. A real product would need a real index feed.
- **Testnet only**, with a mock USDC.
- **Compressed time.** The products mature in hours, not years. A `timeScale` maps demo seconds to years for pricing, so fair values stay meaningful.
- The pricer is a plain GBM Monte Carlo with flat vol and rate: no smile, no credit risk of the issuer.
- The Bloxchain account listed in ENSIP-28 has no verifiable consent proof until Bloxchain accounts support ERC-1271 (see the proposal above).
- The A2A endpoint answers questions about the agent; it does not take orders. Bidding is done by the agent process, not over A2A.
- Three LLMs voting reduces translation errors, it does not remove them. That is why the onchain check exists.
- The v4 pool is seeded by the issuer with a small amount. The Uniswap Liquidity Launcher path (auction proceeds straight into the pool) does not work with CCA v2.1.0 on Sepolia today, see [`docs/feasibility.md`](docs/feasibility.md).

## AI usage

See [AI_USAGE.md](AI_USAGE.md).

## License

MIT
