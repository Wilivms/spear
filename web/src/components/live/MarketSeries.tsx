"use client";

import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { etherscan, short, type Feed } from "@/lib/feed";
import { connect, type Wallet } from "@/lib/live";
import { explainFix, readMarket, triggerFixing, type MarketState } from "@/lib/market";
import { readSettlement, type NoteSettlement } from "@/lib/settlement";

const POLL_MS = 15_000;
const LEVELS: Record<string, { label: string; bps: number }> = {
  cpn: { label: "capital protected at", bps: 10_000 },
  fin: { label: "knock-out at", bps: 13_000 },
  kirc: { label: "knock-in at", bps: 6_000 },
};

const usd = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const utc = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;

function wait(seconds: number) {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

export function MarketSeries({ market, agents }: { market: NonNullable<Feed["market"]>; agents: Feed["agents"] }) {
  const oracle = market.oracle as Address;
  const [state, setState] = useState<MarketState>();
  const [settlements, setSettlements] = useState<Record<string, NoteSettlement>>({});
  const [failed, setFailed] = useState(false);
  const [account, setAccount] = useState<Address>();
  const [wallet, setWallet] = useState<Wallet>();
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState("");
  const [sent, setSent] = useState<Record<number, { hash: Hex; status: string; via: string }>>({});

  const refresh = () => {
    Object.values(market.products).forEach((p) =>
      readSettlement(p)
        .then((s) => setSettlements((prev) => ({ ...prev, [p.key]: s })))
        .catch(() => undefined),
    );
    return readMarket(oracle)
      .then((s) => {
        setState(s);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  };

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [oracle]);

  const onTrigger = async (index: number, date: number) => {
    setError("");
    setBusy(index);
    try {
      let who = account;
      let signer = wallet;
      if (!who || !signer) {
        const connected = await connect();
        who = connected.account;
        signer = connected.wallet;
        setAccount(who);
        setWallet(signer);
      }
      const result = await triggerFixing(signer, who, oracle, index, date);
      setSent((prev) => ({ ...prev, [index]: result }));
      await refresh();
    } catch (e) {
      setError(explainFix(e));
    } finally {
      setBusy(undefined);
    }
  };

  const agentName = (holder: string) => Object.values(agents).find((a) => a.account.toLowerCase() === holder.toLowerCase())?.ens ?? short(holder);

  const clearing = (key: string) => {
    const closed = market.events.find((e) => e.step === "auction-closed" && e.product === key);
    return closed ? String(closed.reason ?? "").match(/clearing ([\d.]+)/)?.[1] : undefined;
  };

  return (
    <section className="live-block">
      <h2 className="live-heading">5 · Market series, settled on Chainlink</h2>
      <p className="live-dim market-lede">
        The same three notes, same barriers, on the Chainlink ETH/USD feed of Sepolia. The fixings are not published by our agent: once a date has passed, anyone can record it. The contract reads the feed itself, takes the price in force at the date, rejects a price older than 2 hours, and stores the price and the Chainlink round as proof. A fixing cannot be recorded early or rewritten.
      </p>
      <dl className="live-facts">
        <div>
          <dt>Strike, ETH/USD</dt>
          <dd className="doto">{state ? usd(state.initial) : "–"}</dd>
        </div>
        <div>
          <dt>Chainlink now</dt>
          <dd className="doto">{state ? usd(state.latest.price) : "–"}</dd>
        </div>
        <div>
          <dt>Oracle</dt>
          <dd>
            <a href={etherscan("address", oracle)} target="_blank" rel="noreferrer">{short(oracle)}</a>
          </dd>
        </div>
      </dl>
      {failed && <p className="live-bad">could not reach Sepolia, retrying</p>}

      <div className="market-products">
        {Object.values(market.products).map((p) => (
          <div key={p.key} className="market-product">
            <span className="market-name">{p.name}</span>
            <span className="live-dim">
              {LEVELS[p.key]?.label} {state ? `${usd((state.initial * LEVELS[p.key].bps) / 10_000)} USD` : `${LEVELS[p.key]?.bps / 100}%`}
              {clearing(p.key) ? ` · cleared at ${clearing(p.key)} USDC/note` : ""}
            </span>
            <a href={etherscan("address", p.note)} target="_blank" rel="noreferrer">note ↗</a>
          </div>
        ))}
      </div>

      <ol className="market-fixings">
        {(state?.fixings ?? market.observationDates.map((date, index) => ({ index, date }))).map((f: MarketState["fixings"][number]) => {
          const due = state ? state.now >= f.date : false;
          const done = f.level !== undefined;
          return (
            <li key={f.date} className={done ? "is-done" : due ? "is-due" : ""}>
              <span className="market-date">Fixing {f.index + 1} · {utc(f.date)}</span>
              {done ? (
                <span>
                  <b className="doto">{usd(f.level!)}</b> USD ({((f.level! / state!.initial) * 100).toFixed(2)}% of strike) · Chainlink round {f.roundId!.toString()} updated {utc(f.updatedAt!)} · recorded by{" "}
                  <a href={etherscan("address", f.fixer!)} target="_blank" rel="noreferrer">{short(f.fixer!)}</a>
                  {sent[f.index] && (
                    <>
                      {" · "}
                      <a href={etherscan("tx", sent[f.index].hash)} target="_blank" rel="noreferrer">your tx ↗</a>
                    </>
                  )}
                </span>
              ) : (
                <span className="live-dim">{state ? (due ? "due now: anyone can record it" : `in ${wait(f.date - state.now)}`) : "…"}</span>
              )}
              {!done && (
                <button className="live-button" disabled={!due || busy !== undefined} onClick={() => onTrigger(f.index, f.date)}>
                  {busy === f.index ? "Waiting for your wallet…" : "Trigger fixing"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {error && <p className="product-status is-error">{error}</p>}

      <h3 className="secondary-title">Settlement and redemptions</h3>
      <div className="market-products">
        {Object.values(market.products).map((p) => {
          const s = settlements[p.key];
          return (
            <div key={p.key} className="market-product">
              <span className="market-name">{p.name}</span>
              <span className={s?.settled ? "" : "live-dim"}>
                {!s && "…"}
                {s && !s.settled && `not settled yet: after the last fixing (${utc(s.maturity)}), anyone can call settle(); the agents then redeem`}
                {s?.settled && (
                  <>
                    settled, pays <b className="doto">{usd(s.paid!)}</b> USDC/note
                    {s.redemptions.map((r) => (
                      <span key={r.tx}>
                        {" · "}
                        {agentName(r.holder)} redeemed {r.notes.toFixed(2)} notes for {usd(r.usdc)} USDC{" "}
                        <a href={etherscan("tx", r.tx)} target="_blank" rel="noreferrer">↗</a>
                      </span>
                    ))}
                    {s.logsFailed && " · redemptions: log history unreachable, retrying"}
                  </>
                )}
              </span>
              {s?.settleTx ? (
                <a href={etherscan("tx", s.settleTx)} target="_blank" rel="noreferrer">settle tx ↗</a>
              ) : (
                <span />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
