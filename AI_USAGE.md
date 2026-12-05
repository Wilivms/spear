# AI_USAGE — how AI was used in this project

This file documents honestly what came from Wiliams and what came from AI, as ETHGlobal rules require. "Before the hackathon" covers ideation and research (December 2 and 3, 2026, before hacking started at 18:00 Paris time). "During the hackathon" is filled in as development goes.

## Tools
- **Claude (Anthropic, Claude Opus 5.5)** in the Claude app, connected to Wiliams' Mac: brainstorming, critique of ideas, prior-art research, review of partner stacks, planning documents, research tests, code.
- **Claude in Chrome**: full reading of partner pages (ETHGlobal prize page, Hedera, SaucerSwap, Uniswap, ENS and Bloxchain docs) and of the projects cited.
- **Claude Code** (Cursor extension): tool setup (MCP servers and plugins). No product code before 18:00.
- **Models called through APIs during research tests**: Claude Haiku 5.5, Claude Sonnet 5.5, Gemini Flash Lite, gpt-oss-20b and gpt-oss-120b, Qwen 3.8 27B (via Groq).

## Before the hackathon: brainstorming (about 8 hours over three sessions)
Sessions: Dec 2 around 17:00–20:00, Dec 2 23:30 – Dec 3 02:30, Dec 3 11:30–13:15 (Paris time).

Legend: **[W]** proposed by Wiliams, **[C]** proposed by Claude, **[W+C]** built together. In every case Claude did the prior-art research and the critique; the final decision was always Wiliams'.

### Session 1 — Dec 2, late afternoon: Herd Reader
1. **[W]** Two starting directions: an agentic version of Coil (a previous project of Wiliams) and a fleet of market makers. Claude's critique: in both, the LLM would be decorative.
2. **[W]** Working rule: best idea first; less contested tracks only if the integration is natural.
3. **[C]** Prior-art search on a list of 10 ideas (partly proposed by Claude): 7 already built, often awarded.
4. **[W+C]** **Herd Reader**: Wiliams' market-maker fleet turned into a market maker that simulates the herd of LLM agents to anticipate their order flow. Wiliams validated it and named the two main risks (does the herd exist? the latency race).
5. **[C]** Research and framing tests: SaucerSwap testnet activity, Hedera agent templates, a set of 22 dated news items, a first test on 286 decisions from 13 LLM personas.
6. **[C]** Decisions delegated by Wiliams: splitting one success criterion in two (predictability vs. accuracy), a "re-center, don't withdraw" rule for the liquidity agent.

### Session 2 — night of Dec 2 to 3: Herd Reader dropped, exploration
1. **[W]** Asked for a brutal critique. **[C]** Finding from the test data: a single LLM call does almost as well as the 9 personas (r = 0.89 vs. 0.92), so simulating the herd adds little.
2. **[W]** Wiliams does not target the "Most Profitable" prize and sets the rule "if it doesn't work, we don't force it". Herd Reader is dropped.
3. Directions explored, then rejected:
   - **[C]** An agent that reads term sheets of tokenized assets and checks token keys: judged not interesting by Wiliams.
   - **[W]** An advanced treasury agent on the SaucerSwap V3 order book: crowded topic (at least 8 projects), order book with no volume.
   - **[C]** An evolving fleet of trading agents: already built (Mendel, EvoYield).
   - **[W]** Flip the hackathon and build a tool for the stack; **[C]** an agent test harness: already built (fireGlobe, Aegis Arena, DTap), and a dev tool fits no prize.
   - **[C]** An insurer for AI agents: reworked at Wiliams' request ("is this the best way to do it?"), left open without validation.
4. **[W]** Asked for a full review of the partners' stacks.

### Session 3 — Dec 3, late morning: the chosen idea
1. **[W]** Analysis of a project by friends from DeVinci Blockchain (ETHDenver 2026) to understand what wins a bounty. **[C]** Analysis: deep integration of each sponsor's flagship features, verifiable demo.
2. **[W]** "As close as possible to each stack": Claude lists each partner's flagship features and the natural combinations.
3. **[W]** Choice of the trio **ENS + Uniswap + Bloxchain**, using their latest features.
4. **[C]** Technical direction: a Uniswap CCA token sale whose validation hook only accepts verifiable agents (ENSv2 identity, Bloxchain mandate).
5. **[W]** **Key contribution: put structured products behind the tokens**, and ask whether there is a real need. **[C]** Case for the need (opaque prices, no secondary market, complexity-based access) and precedent (DeFi option vault auctions).
6. **[W]** Question: "are LLMs really better than quant tools?" **[C]** Answer: not for computing a price. Hence the architecture rule: the LLM translates the product into a payoff, a quant engine values it, the chain verifies it.
7. **[C]** Payoff translation test: 59 exact programs out of 60 (5 models, 6 products, 289 scenarios).
8. **[W]** Validated the 3 demo products: a capital-protected note, a knock-in reverse convertible, and an unusual product discovered by the agents during the demo.

### Rules followed before 18:00
- No product code written before the hackathon started.
- Test scripts ran outside this repository and are not reused.

## What Wiliams decided

Every prompt Wiliams sent to Claude Code during the hackathon is in [`docs/ai/prompts.md`](docs/ai/prompts.md), verbatim and timed. The decisions below are his; Claude wrote and tested the code that carries them out.

- **The idea**: tokenized structured products sold through a Uniswap CCA, where only verified agents under a mandate may bid (Dec 3, before the hackathon).
- **The partners**: ENS + Uniswap + Bloxchain, on their latest features, after dropping Hedera and the Herd Reader idea.
- **The official Bloxchain account**: keep the agents on Bloxchain's own governed account (a factory clone the hook can check), and list it in ENSIP-28 without a proof since it has no ERC-1271, rather than a custom account built to satisfy ENSIP-28. The missing piece is written up as a proposal to Bloxchain ([`proposals/bloxchain-erc1271`](proposals/bloxchain-erc1271)).
- **No compromise, no decorative integration**: a partner only appears where it has a real role; the LLM never computes a price; limits are stated in the README rather than hidden.
- **The Chainlink series**: a second series of the same three notes fixed on the live Chainlink ETH/USD feed by anyone, to answer the criticism that the filmed run follows a scripted fixing path.
- **The secondary market and the approve hole**: spotting that an agent key could approve any spender, moving approvals to the owner, and adding alpha's mandate-bound buys on the v4 pools through a dedicated buyer contract rather than the Universal Router.
- **The final review**: which findings to fix before the freeze, the wording of the limits, and freezing the repo at the deadline.
- **The video**: filming run 5 and the live buy, writing the voice-over, and validating the edit shot by shot.

## During the hackathon

| Date (Paris) | What | Who |
|---|---|---|
| Dec 3, 23:55 | Project name. Claude proposed Greek and Latin names, including *Hasta* (Roman auctions *sub hasta*). Wiliams picked "Spear". Claude proposed the acronym "Structured Products Exchange for Agents with Rules"; Wiliams chose S.P.E.A.R. and the double meaning. | [W+C] |
| Dec 4, 00:05 | Repository setup, README and this file, written by Claude, reviewed by Wiliams. | [C] |
| Dec 4, 00:10–01:00 | Feasibility checks (`docs/feasibility.md`): Claude read the CCA, ENSv2 and Bloxchain sources, queried live Sepolia state and drafted the hook design. Wiliams asked for the checks and reviews the results. | [C] |
| Dec 4, 01:00 | Phase 0 setup: Claude generated the keys locally, the Foundry and TypeScript scaffolding and the funding script. Claude pinned the CCA library to v2.0.0 to match the Sepolia factory. | [C] |
| Dec 4, 02:45 | Phase 1 contracts and tests written by Claude: oracle, payoffs, note, validation hook, fork tests against live Sepolia. Claude found and fixed two wrong assumptions of its own feasibility notes (CCA factory address, ENSv2 resolver API) by reading the deployed bytecode and the matching source branch. | [C] |
| Dec 4, 01:35 | Phase 2 provisioning scripts (Bloxchain, ENSv2, ERC-8004, checks) written and run by Claude. Wiliams specified mandate integrity (agents cannot edit their own mandate) and the separate FIXING_AGENT oracle key; Claude implemented them in the hook and scripts and found the silent out-of-gas reverts on Sepolia. | [W+C] |
| Dec 4, 02:10 | Phase 3: Claude checked the Liquidity Launcher path against the deployed bytecode, documented why it fails with CCA v2.1.0 and wrote the direct v4 pool seeding with its fork test. | [C] |
| Dec 4, 02:50 | Phase 4 agents written by Claude: payoff DSL, Monte Carlo pricer, three-model translation vote, onchain verification grid, bidding through Bloxchain. Design rule from Wiliams: the LLM only translates, a deterministic engine prices, the onchain payoff is the reference. | [W+C] |
| Dec 4, 11:00 | Phase 4b demo run and the live Sepolia cycle, run and debugged by Claude (RPC failures, exit of partially filled bids, agent top-up). Wiliams spotted that the auctions cleared at the floor and asked for supply sized from the mandates, and for Qwen in place of Gemini; Claude implemented both and checked them on a fork first. | [W+C] |
| Dec 4, 11:00 | Phase 5 front written by Claude following Wiliams' design brief; Wiliams set up the Vercel project and listed the fixes (endless loading, full product names, price gaps). | [W+C] |
| Dec 4, 11:00 | Phase 6 drafts by Claude: README, demo video script. Wiliams records the video. | [C] |
| Dec 4, 17:30 | ENS fleet subtree, status delegation, ENSIP-28/31, A2A cards, cent tick, scripted fixing path, front changes and `/live`, sandbox auction: written and tested by Claude on a Sepolia fork, then provisioned live. Wiliams set the list (A to G), the order, the stop points and the rule that the auction is not shortened for the video. | [W+C] |
| Dec 4, 19:00 | Preparation before the opening and its guard, MCP and A2A endpoints, ERC-1271 proposal and PR text for Bloxchain, director mode for filming: written and tested by Claude. Wiliams set each requirement, the acceptance criteria of the rehearsal and the decision to send the Bloxchain PR himself. | [W+C] |
| Dec 4, 22:30 | RPC failover for viem and forge, onchain outcomes in the front: written and tested by Claude on a fork. Wiliams chose the RPC order, the rule that the paid RPC never reaches the front or Vercel, and the move of fixings out of the feed. | [W+C] |
| Dec 5, 01:30 | Bloc A: fleet board, judge flow fixes, gate scene and legend, header, README for judges, `--publish`, time-travel test of the judge flow: written and tested by Claude. Wiliams set the list, the acceptance criteria, the rule to keep 10-minute fixings unless 3 minutes were proven safe, and that he launches the filmed run himself. | [W+C] |
| Dec 5, 04:30 | After run 5: confirmIssue fix of the fixing schedule, pool links under the banners, passport label and read fix; Bloc B: Chainlink feed measurement, `ChainlinkFixingOracle` and its tests, market mode of `demo-run`, `/live` section 5 with Trigger fixing, market series deployed on Sepolia, README "Demo choices and limits" and run 5 tables, demo script voice-over: written and tested by Claude on forks, then run live. Wiliams set the three fixes and their fork criterion (10 minutes real between fixings), the market series terms (dates Dec 7, 8, 9, maturity Dec 9, same barriers, permissionless fixing with roundId proof, stale-price rejection), the list a) to i) of the README section, the requirement to state the 21 s gap honestly, and the voice-over sentence. | [W+C] |
| Dec 5, 06:45 | Commit history section, home sentence under the title, secondary market checks (Bloxchain timelock, alpha's fair value against the v4 pools after price impact, redemption of the full balance): written and computed by Claude. Wiliams wrote the sentence and set the conditions of the secondary market. | [W+C] |
| Dec 5, 08:30 | Approve hole: Claude tested it on a fork, read the Bloxchain RBAC source to check that grants can be moved to the owner without timelock, wrote the fix, the checks and the README table, applied it on Sepolia after a fork rehearsal of the market series. Wiliams spotted the hole, chose to move approvals to the owner, and set the tests and the order. | [W+C] |
| Dec 5, 09:45 | Secondary market: Claude wrote SpearPoolBuyer and its tests, alpha's repricing and quantity rule, the buy script with director banners, the `/live` section and the README limit, rehearsed everything on a fork and set it up on Sepolia. Wiliams chose a dedicated buyer contract over the Universal Router, the stopping rule (marginal price under fair value minus margin, no inflated quantity, no KIRC), the mandate checks, and keeps the buy itself for the camera. | [W+C] |
| Dec 5, 12:30 | Final review and last batch: Claude reviewed the repo as a judge (README claims against the code, security, dates, links), then wrote the README fixes and limit g3, the "who uses it" line, the log fallback chain of the front and its tests, the deadline freeze of `publishFeed`, the settlement view of section 5, and ran the fork tests with a fake Chainlink feed. Wiliams chose which findings to fix, the wording of the mandate-cap limit, the "who uses it" sentence, the citation, the freeze after the deadline, and ran alpha's live buy. | [W+C] |
| Dec 5, 15:30 | Post-submission cleanup (no behaviour change): Claude scanned the history and tracked files for keys (none; two fork-test constants are a public Anvil key and an unfunded test key), checked links and line anchors, re-pointed three drifted anchors, ran every test suite and the web build. | Wiliams decided the scope and what to delete; Claude Code ran it |
| Dec 5, 22:15 | Who gains and /demo: Claude extracted the pure bid planning into `agents/src/plan.ts` (shared by the agents and the site), wrote the run 5 export and replay (`agents/src/replay.ts`, `scripts/export-replay.ts`, `scripts/who-gains.ts`), the README section, the `/demo` page and the tests; it checked both citations (Crossref; Henderson & Pearson's abstract on IDEAS). | Wiliams decided the feature, the mandate inputs, the fill rule, the issuer argument and the honesty caveats; Claude Code implemented |

## Commit history

Commit `404dbca` (Dec 4, 07:25) is large: 8,761 lines added. 6,356 of them are `web/package-lock.json`; the `create-next-app` skeleton (config files, `web/README.md`, `.gitignore`) is also included. The other 2,405 lines are mostly hand-written code (about 2,250 once the skeleton files are removed): the resumable `demo-run` and the first version of the front, written in the same session. Every commit after it covers a single feature.
