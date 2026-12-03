# CLAUDE.md — S.P.E.A.R.

You are building **S.P.E.A.R. (Structured Products Exchange for Agents with Rules)** for ETHGlobal Agentic Markets 2026, solo with Wiliams. Read this file, then `docs/PLAN.md` (what to build, in order), then `docs/feasibility.md` (verified addresses and interfaces). `docs/PROGRESS.md` is where you log progress.

## Deadline
- Hacking started Thu Dec 3, 18:00 Paris. Submission: **Sun Dec 6, 18:00 Paris**. Aim for a complete submission by Sun 14:00.

## Absolute rules
1. **Never print, log or commit a private key or API key.** Read secrets only from `.env` (gitignored). Use file redirections, never `echo`/`console.log` of secrets.
2. **Testnet only (Sepolia).** Never touch mainnet.
3. **Small, frequent commits** with clear messages (ETHGlobal rule). Push after tests pass. End every commit message with:
   ```
   Co-Authored-By: Claude <noreply@anthropic.com>
   ```
4. **Log AI usage**: after each phase, add a row to the "During the hackathon" table of `AI_USAGE.md` (what was generated with AI, what Wiliams decided).
5. **Code style**: clean, readable, **no inline comments**. Foundry for contracts, TypeScript + viem for scripts and agents.
6. **The LLM never computes a price.** It only translates a term sheet into a formal payoff; a deterministic engine prices; the payoff is checked against the onchain payoff contract before any bid.
7. **Partner integrations must be real**, using their latest features (CCA validation hook, ENSv2 data records, Bloxchain governed accounts). No decorative integration.
8. **Time-travel tests**: every time-dependent piece (auction blocks, fixings, maturity, mandate expiry) is tested from today to +30 days with `vm.warp`/`vm.roll` (contracts) or an injectable clock (TS). No hardcoded dates that break after the deadline: judging runs until Dec 10.
9. When blocked by something only Wiliams can do (faucet, a decision, a login), stop and say exactly what is needed.

## Working with Wiliams
- Answer in French, short and direct. Brutal honesty: flag weaknesses yourself.
- At the end of each phase: update `docs/PROGRESS.md` and print a short report (done / tested / blocked / next) that Wiliams can forward.
- Wiliams is an engineering student at ESILV, major in quantitative finance.
