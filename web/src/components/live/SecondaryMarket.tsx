"use client";

import { useEffect, useState } from "react";
import { etherscan, productName, short, type Feed } from "@/lib/feed";
import { readSecondary, type SecondaryState } from "@/lib/secondary";

const POLL_MS = 20_000;
const usd = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const utc = (t: number) => `${new Date(t * 1000).toISOString().slice(5, 16).replace("T", " ")} UTC`;

export function SecondaryMarket({ feed }: { feed: Feed }) {
  const secondary = feed.market?.secondary;
  const [state, setState] = useState<SecondaryState>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!secondary) return;
    const refresh = () =>
      readSecondary(secondary, feed.market?.events ?? [], Object.fromEntries(Object.entries(feed.agents).map(([name, a]) => [name, a.account])))
        .then((s) => {
          setState(s);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [secondary, feed]);

  if (!secondary) return null;
  const agentOf = (account?: string) => Object.values(feed.agents).find((a) => a.account.toLowerCase() === account?.toLowerCase());

  return (
    <section className="live-block">
      <h2 className="live-heading">6 · Secondary market, Uniswap v4</h2>
      <p className="live-dim market-lede">
        After the auctions, each note of the market series trades in a v4 pool seeded at the clearing price with 40 notes. Read only: there is no buy button here. alpha is the only account allowed to buy, and only through SpearPoolBuyer. It buys while the marginal price stays under its fair value minus its margin. The liquidity is thin, so a single note moves the price by several USDC.
      </p>
      {failed && <p className="live-bad">could not reach Sepolia, retrying</p>}
      {state?.source === "feed" && <p className="live-dim">Swap history from the run log: the Sepolia log history is unreachable right now.</p>}
      <div className="secondary-pools">
        {(state?.pools.length ? state.pools : Object.keys(secondary.pools).map((key) => ({ key }))).map((p: Partial<SecondaryState["pools"][number]> & { key: string }) => (
          <div key={p.key} className="secondary-pool">
            <span className="market-name">{productName(p.key)}</span>
            <span>
              <b className="doto">{p.price !== undefined ? usd(p.price) : "–"}</b> <span className="live-dim">USDC/note</span>
            </span>
            <span className="live-dim">
              {p.ask !== undefined ? `buy at ${usd(p.ask)} with the 0.3% fee · ${p.notes!.toFixed(2)} notes, ${usd(p.usdc!)} USDC in the pool` : "…"}
            </span>
            {secondary.pools[p.key]?.seedTx && (
              <a href={etherscan("tx", secondary.pools[p.key].seedTx!)} target="_blank" rel="noreferrer">pool seeded ↗</a>
            )}
          </div>
        ))}
      </div>
      <h3 className="secondary-title">Swaps</h3>
      {state && state.swaps.length === 0 && <p className="live-dim">No swap yet on these pools.</p>}
      {state && state.swaps.length > 0 && (
        <ol className="secondary-swaps">
          {state.swaps.map((s) => {
            const agent = agentOf(s.buyer);
            return (
              <li key={`${s.tx}-${s.key}`}>
                <span className="live-dim">{s.time ? utc(s.time) : `block ${s.block}`}</span>
                <span>
                  {agent ? agent.ens : s.side === "buy" ? "a buyer" : "a seller"} {s.side === "buy" ? "bought" : "sold"} <b>{s.notes.toFixed(2)}</b> {productName(s.key)} for <b>{usd(s.usdc)}</b> USDC ({usd(s.usdc / s.notes)} per note)
                </span>
                <a href={etherscan("tx", s.tx)} target="_blank" rel="noreferrer">tx ↗</a>
              </li>
            );
          })}
        </ol>
      )}
      {secondary.poolBuyer && (
        <p className="live-dim">
          SpearPoolBuyer: <a href={etherscan("address", secondary.poolBuyer)} target="_blank" rel="noreferrer">{short(secondary.poolBuyer)}</a>
        </p>
      )}
    </section>
  );
}
