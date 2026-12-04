"use client";

import { useEffect, useState } from "react";
import { etherscan, short, txHash, type Feed } from "@/lib/feed";
import { BLOCK_SECONDS, locate, readAuctionView, readText, validatedBids, type AuctionView, type LiveTarget, type ValidatedBid } from "@/lib/live";

type Status = { ens: string; text: string };

const duration = (seconds: number) => (seconds < 7_200 ? `${Math.round(seconds / 60)} min` : seconds < 172_800 ? `${Math.round(seconds / 3_600)} h` : `${(seconds / 86_400).toFixed(1)} days`);

export function LiveAuction({ target, feed }: { target: LiveTarget; feed: Feed }) {
  const [view, setView] = useState<AuctionView>();
  const [bids, setBids] = useState<ValidatedBid[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let last = 0n;
    const tick = async () => {
      try {
        const v = await readAuctionView(target.auction);
        if (!alive) return;
        setView(v);
        setFailed(false);
        if (v.block === last) return;
        last = v.block;
        const upTo = v.block < v.endBlock ? v.block : v.endBlock;
        const list = await validatedBids(v.hook, v.fleet, v.startBlock, upTo);
        if (alive) setBids(list.reverse());
      } catch {
        if (alive) setFailed(true);
      }
    };
    tick();
    const id = setInterval(tick, BLOCK_SECONDS * 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [target]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const names = Object.values(feed.agents).map((a) => a.ens).filter(Boolean);
      const out: Status[] = [];
      for (const ens of names) {
        const where = await locate(ens).catch(() => undefined);
        out.push({ ens, text: where ? await readText(where.resolver, ens, "agent-status") : "" });
      }
      if (alive) setStatuses(out);
    };
    load();
    const id = setInterval(load, BLOCK_SECONDS * 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [feed]);

  const refused = feed.events.filter((e) => e.step === "bid" && e.product === target.key && !e.ok && e.sent !== false && txHash(e));
  const phase = !view ? "reading Sepolia" : view.block < view.startBlock ? `opens in ${Number(view.startBlock - view.block)} blocks` : view.block < view.endBlock ? `closes in ${Number(view.endBlock - view.block)} blocks` : "closed";
  const eta = view && view.block < view.endBlock ? Number((view.block < view.startBlock ? view.startBlock : view.endBlock) - view.block) * BLOCK_SECONDS : 0;

  return (
    <section className="live-block">
      <h2 className="live-heading">2 · The auction, block by block</h2>
      <dl className="live-facts is-wide">
        <div>
          <dt>Block</dt>
          <dd className="doto">{view ? view.block.toString() : "–"}</dd>
        </div>
        <div>
          <dt>Auction</dt>
          <dd>
            {phase}
            {eta > 0 && <span className="live-dim"> · ~{duration(eta)}</span>}
          </dd>
        </div>
        <div>
          <dt>Clearing, USDC/note</dt>
          <dd className="doto">{view ? view.clearing.toFixed(2) : "–"}</dd>
        </div>
        <div>
          <dt>Floor</dt>
          <dd className="doto">{view ? view.floor.toFixed(2) : "–"}</dd>
        </div>
        <div>
          <dt>Supply, notes</dt>
          <dd className="doto">{view ? view.supplyNotes.toLocaleString("en-US") : "–"}</dd>
        </div>
        <div>
          <dt>Demand above clearing, USDC</dt>
          <dd className="doto">{view ? Math.round(view.demandAbove).toLocaleString("en-US") : "–"}</dd>
        </div>
        <div>
          <dt>Raised, USDC</dt>
          <dd className="doto">{view ? Math.round(view.raised).toLocaleString("en-US") : "–"}</dd>
        </div>
        <div>
          <dt>Contracts</dt>
          <dd>
            <a href={etherscan("address", target.auction)} target="_blank" rel="noreferrer">auction</a>
            {" · "}
            <a href={etherscan("address", view?.hook ?? target.hook)} target="_blank" rel="noreferrer">hook</a>
          </dd>
        </div>
      </dl>
      {failed && <p className="product-status is-error">could not read Sepolia, retrying</p>}

      <div className="live-columns">
        <div>
          <h3 className="live-sub">Bids accepted by the hook</h3>
          {bids.length === 0 ? (
            <p className="feed-empty">No bid validated yet on this auction.</p>
          ) : (
            <ul className="live-list">
              {bids.map((b) => (
                <li key={`${b.tx}-${b.ens}`}>
                  <span className="feed-who">{b.ens}</span>
                  <span>{b.amount.toLocaleString("en-US")} USDC</span>
                  <a href={etherscan("tx", b.tx)} target="_blank" rel="noreferrer">
                    block {b.block.toString()}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {refused.length > 0 && (
            <>
              <h3 className="live-sub">Refused during the demo run (from the agents&apos; log)</h3>
              <ul className="live-list is-rejected">
                {refused.map((e) => (
                  <li key={txHash(e)}>
                    <span className="feed-who">{feed.agents[e.agent!]?.ens ?? e.agent}</span>
                    <span>{String(e.reason ?? "").replace(/^rejected: /, "")}</span>
                    <a href={etherscan("tx", txHash(e)!)} target="_blank" rel="noreferrer">
                      {short(txHash(e)!)}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div>
          <h3 className="live-sub">Agent status, read from ENS</h3>
          <ul className="live-list is-status">
            {statuses.map((s) => (
              <li key={s.ens}>
                <span className="feed-who">{s.ens}</span>
                <span className="live-status">{s.text || "no status yet"}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
