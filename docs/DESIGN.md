# DESIGN — front of S.P.E.A.R.

Inspiration: the motion language of birds.murmell.com (studied Dec 4, 2026). **Take the techniques, not the assets**: no copied text, logos, images or layout. Skip anything like their light calendar section: the whole site stays dark.

## What makes that site work (to reproduce with our own content)
- **Black background, one 2D canvas behind everything**, a few thousand small particles. The particles drift as a flock, then **morph into shapes** when a section enters the viewport (they used a bird, then logos). Particle colour changes with the active item.
- **Smooth scroll + scroll-driven timelines**: GSAP + ScrollTrigger + Lenis.
- **Scroll-reveal text**: a long sentence starts dim; words light up one by one as you scroll; a few key phrases get a white highlight box.
- **Typography mix**: a heavy grotesk for headlines (Geist), an italic serif for one emphasised word per headline (Instrument Serif), a mono for labels and metadata (Geist Mono), a dot-matrix font for numbers (Doto).
- **Sticky list + visual**: on the left a numbered list (01–06) whose active row gets a coloured left border; on the right the particle shape for that row and a thin progress bar "01 / 06".
- Small details: a ticking countdown in boxed mono digits in the header, an infinite marquee of big words, a huge faded wordmark in the footer, a custom circular cursor.

## Our version (all dark)
1. **Hero**: particles form a **spear** that dissolves into a flock of agents. Headline: "Structured products, *sold sub hasta*." Sub-line in mono: "An onchain auction where only verified, mandated agents may bid." Header countdown = time left in the live auction (from chain state, not hardcoded).
2. **Scroll-reveal paragraph**: the *sub hasta* story; highlighted phrases: "under the spear", "verified agents", "under a mandate".
3. **The three products** (sticky list + visual): 01 Capital-Protected Note, 02 Knock-In Reverse Convertible, 03 Shark-Fin Note. For each, the particles draw the **payoff diagram** (redemption vs final level, barrier and cap lines in mono labels). Accent colour per product. Under the list: term sheet summary, risk class, auction status.
4. **The gate**: particles flow toward a vertical line (the validation hook); allowed bids pass, rejected ones bounce off and turn red. Next to it, the live feed of bids: agent ENS name, size, price, ✅ or ❌ with the exact revert reason (`NotionalCapExceeded`, …), Etherscan link.
5. **Agents' reasoning**: for each agent, the translated payoff (DSL), fair value, verification result on the scenario grid, the 3-model vote, and the decision.
6. **Partners strip** as a marquee of plain words: "Uniswap CCA · ENSv2 · Bloxchain" (text only, no logos).
7. **Footer**: huge faded "S.P.E.A.R." wordmark, repo link, AI usage link.

## Constraints
- Read-only, no private key (see PLAN Phase 5).
- Respect `prefers-reduced-motion`: static shapes, no smooth scroll.
- Particle count adapts to the device (fewer on mobile); target 60 fps on a laptop.
- Time box: **one landing + one live dashboard section**. If time runs short, cut 5 and the gate animation before cutting the live feed.
