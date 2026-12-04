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
      </section>

      {target && feed && (
        <>
          <TryToBid target={target} />
          <LiveAuction target={target} feed={feed} />
        </>
      )}
      {feed && <FleetBoard feed={feed} />}
      {feed && <Passport feed={feed} />}
    </main>
  );
}
