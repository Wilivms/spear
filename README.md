# 🔱 S.P.E.A.R.

**Structured Products Exchange for Agents with Rules**

> In ancient Rome, public auctions were held *sub hasta*: "under the spear". A spear planted in the ground marked an official sale, held under public authority. S.P.E.A.R. brings that idea onchain: an official auction for structured products, where only verified agents acting under a mandate may bid.

Built for [ETHGlobal Agentic Markets 2026](https://ethglobal.com/events/agenticmarkets).

## The problem

Retail structured products (capital-protected notes, reverse convertibles, autocallables) are sold at opaque prices. Studies of issuer pricing find a systematic markup over fair value. There is no real secondary market, and access depends on whether the buyer is deemed able to understand the product.

## The idea

1. An issuer tokenizes a structured product and sells it through a **Uniswap Continuous Clearing Auction (CCA)**.
2. The auction's **validation hook** only accepts bids from agents that can prove two things:
   - **who they are**, through an **ENSv2** name and its agent records;
   - **what they are allowed to do**, through a **Bloxchain** governed account whose mandate limits the products, sizes and counterparties the agent may touch.
3. Bidding agents read the term sheet and translate it into a formal payoff. A deterministic pricing engine values it, and the payoff is checked against the onchain settlement contract before any bid is placed. **The LLM never computes a price.**
4. When the auction ends, the proceeds seed a **Uniswap v4 pool**, which becomes the product's secondary market.

## Partners

| Partner | Role in S.P.E.A.R. |
|---|---|
| Uniswap | CCA sale with a custom validation hook, v4 pool as secondary market |
| ENS | ENSv2 identity for issuers and agents, agent records, subnames for agent fleets |
| Bloxchain | Governed accounts: the mandate each bidding agent must respect, with allowed and rejected actions |

Network: Sepolia.

## Status

Work in progress during the hackathon (December 3 to 6, 2026).

## AI usage

See [AI_USAGE.md](AI_USAGE.md).

## License

MIT
