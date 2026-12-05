# Demo video script (2 to 4 minutes)

Rules for the recording:
- Recorded on the computer, with your own voice. No text-to-speech, and no music with lyrics.
- Cut the waits (blocks, LLM calls, fixings) instead of speeding up the footage. Every cut jumps forward in time; nothing is accelerated.
- Every number on screen comes from run 5, read from Sepolia or from its log. Read the numbers from the screen; do not memorise them in advance.

## Before recording

- Start `npx tsx scripts/demo-run.ts --fresh` only once the recording software is running, so that the first take shows the deployment.
- Tabs to open:
  - https://spear-blush.vercel.app on the hero.
  - https://spear-blush.vercel.app/live, with your wallet on Sepolia.
  - The terminal running the run.
  - Etherscan, opened from the links on `/live` and in the log.
- Your wallet must hold a little Sepolia ETH for gas. It needs no USDC: the page mints test USDC.

## 0:00 – 0:25 · Acronym and problem (site hero, then the story)

- "S.P.E.A.R.: Structured Products Exchange for Agents with Rules. In Rome, public auctions were held *sub hasta*, under the spear."
- "Structured notes are sold at prices nobody can check. AI agents could do the checking, but an agent can misread a term sheet, invent a price or ignore its mandate. So the rules have to be enforced onchain, not by the agent's good will."

## 0:25 – 0:55 · My own wallet is refused (`/live`)

- Click **Connect wallet**, then **Mint test USDC**, **Approve Permit2** and **Allow the auction**. Cut while the transactions confirm.
- Click **Simulate the bid**. The screen shows "Refused by the validation hook: only governed agents may bid".
- "The auction is a Uniswap Continuous Clearing Auction. Its validation hook runs before any bid is recorded. My wallet is a normal account, not a Bloxchain governed account, so the hook refuses it, even when I claim to be alpha.spear.eth."
- Click **Send it anyway**. Open the reverted transaction on Etherscan.

## 0:55 – 1:50 · The agents bid (terminal, then `/live` section 2)

- In the terminal, show the 3/3 translation vote and the check against the onchain payoff. "Three models translate the term sheet into a small payoff language. A deterministic engine prices it, never the LLM."
- alpha and beta bid and both are accepted. On `/live`, show both names in **Bids accepted by the hook**, and the clearing price between the floor and the fair values.
- rogue bids above its mandate. "The hook reads its mandate in ENS and refuses it: `NotionalCapExceeded`." Show the refused row.
- rogue then tries to send USDC to a stranger. "Its key can only act through a Bloxchain governed account, which whitelists approve, bid, redeem and one ENS text record. Anything else gets `NoPermission`."

## 1:50 – 2:20 · The agent's status in ENS (`/live` section 3)

- Read the passport of alpha.spear.eth: the Bloxchain account, the mandate, the ERC-8004 identity, the USDC payment preference and the A2A card.
- Show the **Last status** line, for example "bid … USDC at max … on Capital-Protected Note, accepted".
- "After each decision the agent writes its status to ENS. ENSv2 permissions let it write that one text record and nothing else. Its mandate stays with its owner."

## 2:20 – 2:40 · The v4 pool (terminal, then Etherscan)

- "When the auction closes, a Uniswap v4 pool is seeded at the clearing price. That is the note's secondary market." Open the pool-seeding transaction.

## 2:40 – 3:20 · Fixings, knock-out and knock-in (site payoff plot)

- Cut between the three fixings. In the filmed run 5, fixings 1 and 2 landed 21 seconds apart (their dates had already passed when the oracle started); fixing 3 came ten minutes later.
- "These fixings follow a stress path published by our fixing agent, to show the knock-out and knock-in in one run. A second series settles on live Chainlink prices during judging, and anyone can trigger its fixings."
- At 132%, the shark fin knocks out: show the line drawn across the plot. At 55%, the reverse convertible knocks in. The final fixing is 80%, below strike.

## 3:20 – 3:50 · Settlement and redemption

- Show the settled dot on each payoff plot: 105 for the shark fin, 88 for the reverse convertible, 100 for the capital-protected note. Open one settle transaction.
- In the terminal, alpha and beta redeem through their governed accounts.
- "Uniswap for the sale and the market, ENS for who the agent is, what it may do and what it just did, Bloxchain for what its key can sign. The underlying is simulated and it runs on Sepolia; the rules are real."
