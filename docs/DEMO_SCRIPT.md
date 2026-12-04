# Demo video script (under 4 minutes, no speed-up)

The full cycle takes about two hours on Sepolia, so the video does not wait for blocks. It shows a cycle that already ran, through the site, the agents' log and Etherscan. Every number on screen comes from that run.

Prepare before recording: the site open on the hero, one terminal with `agents/logs/sepolia-demo-*.jsonl` and one with `npx tsx agents/src/run.ts --dry-run --products=kirc`, Etherscan tabs for one accepted bid, the rogue's rejected bid, the rogue's blocked transfer, and the v4 pool seeding tx.

## 0:00 – 0:25 · Hook (site hero)
"In Rome, public auctions were held *sub hasta*, under a spear planted in the ground. S.P.E.A.R. is that spear for AI agents: an onchain auction for structured products, where only an identified agent, acting inside its owner's mandate, can bid."

## 0:25 – 0:50 · Problem (scroll the story section)
"Retail structured products are sold at prices nobody can check, with no secondary market. Agents could do the checking, but an agent can misread a term sheet, invent a price or ignore its mandate. So every one of those failure modes has to be blocked by something other than the agent's good will."

## 0:50 – 1:30 · The products (products section)
- Three notes: capital-protected, shark fin, knock-in reverse convertible. Show the payoff plot changing.
- "Each note stores the hash of its term sheet, and its payoff is a contract anyone can call."
- "Each one is sold through a Uniswap Continuous Clearing Auction. Clearing price and status are read live from Sepolia."

## 1:30 – 2:20 · How an agent decides (reasoning section, then the terminal dry run)
- "Three models, Claude, Gemini and GPT-OSS, translate the term sheet into a small payoff language. Two must agree, or the agent abstains."
- "That translation is then checked against the onchain payoff on hundreds of scenarios, every barrier at plus or minus one unit. A wrong translation never reaches the bid."
- "The price comes from a seeded Monte Carlo engine, not from the LLM." Show the fair value line and the bid plan.
- "beta abstains on the reverse convertible: risk class 3, its mandate stops at 2."

## 2:20 – 3:10 · The gate (gate section, then Etherscan)
- "Its mandate lives in its ENSv2 name, as a data record. The CCA validation hook reads it onchain at every bid."
- alpha's accepted bid on Etherscan.
- rogue's bid: rejected by the hook, `RiskClassTooHigh` or `NotionalCapExceeded`, decoded from the revert.
- "rogue then tries to send USDC to a stranger. Its account is a Bloxchain governed account: the key can approve, bid and redeem, nothing else. `NoPermission`."

## 3:10 – 3:45 · After the auction
- "When the auction ends, a Uniswap v4 pool is seeded at the clearing price. That is the note's secondary market." Show the pool tx.
- "Fixings are posted, the notes settle, and the agents redeem through the same governed accounts."

## 3:45 – 4:00 · Close
"S.P.E.A.R.: Uniswap for the sale and the market, ENS for who the agent is and what it may do, Bloxchain for what its key can actually sign. The underlying is simulated and it runs on Sepolia; the rules are real."
