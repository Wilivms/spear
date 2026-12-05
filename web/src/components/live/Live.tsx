"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadFeed, type Feed } from "@/lib/feed";
import { client } from "@/lib/chain";
import { pickTarget, targets, type LiveTarget } from "@/lib/live";
import { TryToBid } from "./TryToBid";
import { LiveAuction } from "./LiveAuction";
import { Passport } from "./Passport";
import { FleetBoard } from "./FleetBoard";
import { MarketSeries } from "./MarketSeries";
import { SecondaryMarket } from "./SecondaryMarket";

export function Live() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [feedFailed, setFeedFailed] = useState(false);
  const [target, setTarget] = useState<LiveTarget | undefined>();
  const [choice, setChoice] = useState<string>("");

  useEffect(() => {
    loadFeed()
      .then(setFeed)
      .catch(() => setFeedFailed(true));
  }, []);

  useEffect(() => {
    if (!feed) return;
    const list = targets(feed);
    const chosen = list.find((t) => t.key === choice);
    if (chosen) return setTarget(chosen);
    client
      .getBlockNumber()
      .then((block) => setTarget(pickTarget(list, block)))
      .catch(() => setTarget(list[0]));
  }, [feed, choice]);

  const list = feed ? targets(feed) : [];

  return (
    <main className="live">
      <header className="live-top">
        <Link href="/" className="live-brand">
          S.P.E.A.R.
        </Link>
        <span className="live-note">The only page where a wallet connects. Your wallet signs in your browser; no key ever reaches this site.</span>
      </header>

      <section className="live-intro">
        <h1 className="section-title">
          Try to <em>bid</em>.
        </h1>
        <p className="section-lede">
          The auction accepts bids only from Bloxchain accounts whose ENS name carries a mandate. Connect a normal wallet, get test USDC, and watch the validation hook refuse you. Everything on this page is read from Sepolia, block by block.
        </p>
        {list.length > 1 && (
          <label className="live-picker">
            <span>Auction</span>
            <select value={target?.key ?? ""} onChange={(e) => setChoice(e.target.value)}>
              {list.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.kind === "sandbox" ? `${t.name} (open to everyone)` : t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {feedFailed && <p className="product-status is-error">deployment data unavailable</p>}
        <aside className="live-judges">
          <p className="live-judges-title">For judges · 2 minutes</p>
          <p>
            <b>You can</b> connect a Sepolia wallet, mint test USDC, bid on the sandbox auction and see the validation hook refuse you and why, then read the fleet board, an agent passport, and on the <Link href="/">home page</Link> the full cycle already played onchain (bids, clearing, fixings, settlements, redemptions, all with Etherscan links).
          </p>
          {feed?.market && (
            <p>
              <b>You can also</b> record a fixing of the market series yourself (section 5): once its date has passed, the button reads Chainlink onchain from your wallet, and the contract refuses an early, stale or repeated fixing.
            </p>
          )}
          <p>
            <b>Without a wallet</b>, <Link href="/demo">/demo</Link> replays run 5 with a mandate you choose: the real agent code, prices and fixings, nothing sent onchain.
          </p>
          <p>
            <b>You cannot</b> watch an auction run live or rerun the cycle: that needs the issuer and fixing keys and the API keys of three LLMs, held by the agents&apos; operator. The video shows the live run.
          </p>
        </aside>
      </section>

      {target && feed && (
        <>
          <TryToBid target={target} />
          <LiveAuction target={target} feed={feed} />
        </>
      )}
      {feed && <FleetBoard feed={feed} />}
      {feed && <Passport feed={feed} />}
      {feed?.market && <MarketSeries market={feed.market} agents={feed.agents} />}
      {feed?.market?.secondary && <SecondaryMarket feed={feed} />}
    </main>
  );
}
