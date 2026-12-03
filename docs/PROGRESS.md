# PROGRESS

| Date (Paris) | Phase | Done | Tested | Blocked / next |
|---|---|---|---|---|
| Dec 4, 00:30 | prep | CLAUDE.md, PLAN.md, feasibility checks | sources + live Sepolia reads | Phase 0 on Wiliams' Mac |
| Dec 4, 01:00 | 0 | 6 Sepolia keys in `.env` (gitignored), `.env.example`, Foundry project (CCA pinned to v2.0.0 = Sepolia factory, Bloxchain, OZ 5.7), TS workspace (viem, zod, Anthropic SDK, Bloxchain SDK), `scripts/fund.ts` | `forge build`, `npm run typecheck` | DEPLOYER needs ~0.05 Sepolia ETH |
| Dec 4, 02:45 | 1 | Oracle, 3 payoffs, SpearNote (escrow, settle, redeem), SpearValidationHook (Bloxchain clone + ENSv2 addr + `spear.mandate` data record + cumulative cap), 3 term sheets, Deploy script | 41 tests: 22 unit (payoff grids, barrier exactly hit, knock-in/out on final fixing, fuzz, settle time travel 0 to +30 d) + 19 fork Sepolia (every hook revert path on real ENSv2 + Bloxchain, full CCA lifecycle on the real v2.1.0 factory) | Two feasibility errors fixed: CCA factory address (`0x89Dd…` is an LBP strategy, real factory `0x0000…1F26`), ENSv2 resolver API (reads via ENSIP-10 `resolve`, name-based setters). Live deploy waits for Sepolia ETH. Issuer = DEPLOYER, not HUMAN_OWNER (HUMAN_OWNER is the agents' principal). |
