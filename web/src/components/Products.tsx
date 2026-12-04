"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { Address } from "viem";
import { ACCENT, PRODUCT_NAME, PRODUCT_ORDER, etherscan, fairValues, pct, short, type Feed, type ProductKey } from "@/lib/feed";
import { readOutcome, type Outcome } from "@/lib/outcome";
import { PAYOFFS } from "@/lib/payoff";
import { fieldSize, setScene } from "@/lib/field";
import { payoff, payoffAxes } from "@/lib/shapes";
import { auctionPhase, readAuction, type AuctionLive } from "@/lib/chain";

function useLive(feed: Feed | null) {
  const [live, setLive] = useState<Partial<Record<ProductKey, AuctionLive>>>({});
  const [failed, setFailed] = useState<Partial<Record<ProductKey, boolean>>>({});
  const [outcomes, setOutcomes] = useState<Partial<Record<ProductKey, Outcome>>>({});
  useEffect(() => {
    if (!feed) return;
    let alive = true;
    const refresh = async () => {
      for (const key of PRODUCT_ORDER) {
        const p = feed.products[key];
        if (!p?.auction) continue;
        const state = await readAuction(p.auction as Address, p.note as Address).catch(() => undefined);
        if (!alive) return;
        setFailed((prev) => ({ ...prev, [key]: !state }));
        if (state) setLive((prev) => ({ ...prev, [key]: state }));
        const result = await readOutcome(feed, key).catch(() => undefined);
        if (!alive) return;
        if (result) setOutcomes((prev) => ({ ...prev, [key]: result }));
      }
    };
    refresh();
    const id = setInterval(refresh, 12_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [feed]);
  return { live, failed, outcomes };
}

function PriceLadder({ feed, productKey, clearing }: { feed: Feed | null; productKey: ProductKey; clearing?: number }) {
  const floor = feed?.products[productKey]?.floorUsdc;
  const fair = feed ? fairValues(feed, productKey) : [];
  const fairMid = fair.length ? fair.reduce((a, b) => a + b, 0) / fair.length : undefined;
  const fairLabel = fair.length ? (fair.length > 1 ? `${fair[0].toFixed(1)}–${fair.at(-1)!.toFixed(1)}` : fair[0].toFixed(2)) : "–";
  return (
    <dl className="price-ladder">
      <div>
        <dt>Floor</dt>
        <dd className="doto">{floor !== undefined ? floor.toFixed(2) : "–"}</dd>
      </div>
      <div>
        <dt>Clearing</dt>
        <dd className="doto">{clearing !== undefined ? clearing.toFixed(2) : "–"}</dd>
        {clearing !== undefined && floor !== undefined && <span className="gap">{pct(clearing, floor)} vs floor</span>}
      </div>
      <div>
        <dt>Fair value, bidding agents</dt>
        <dd className="doto">{fairLabel}</dd>
        {clearing !== undefined && fairMid !== undefined && <span className="gap">clearing {pct(clearing, fairMid)} vs fair value</span>}
      </div>
    </dl>
  );
}

export function Products({ feed, feedFailed }: { feed: Feed | null; feedFailed: boolean }) {
  const anchor = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const { live, failed, outcomes } = useLive(feed);
  const shapes = useMemo(() => Object.fromEntries(PRODUCT_ORDER.map((k) => [k, payoff(k, fieldSize())])), []);
  const { toX, toY } = payoffAxes();

  useEffect(() => {
    const show = (index: number) => {
      const key = PRODUCT_ORDER[index];
      setActive(index);
      setScene({ kind: "shape", color: ACCENT[key], points: shapes[key], anchor: () => anchor.current?.getBoundingClientRect() ?? null });
    };
    const triggers = items.current.map((el, index) =>
      ScrollTrigger.create({ trigger: el, start: "top 55%", end: "bottom 55%", onEnter: () => show(index), onEnterBack: () => show(index) }),
    );
    return () => triggers.forEach((t) => t.kill());
  }, [shapes]);

  const activeKey = PRODUCT_ORDER[active];
  const spec = PAYOFFS[activeKey];
  const result = outcomes[activeKey];

  return (
    <section className="products" aria-label="The three notes">
      <div className="products-list">
        {PRODUCT_ORDER.map((key, index) => {
          const product = feed?.products[key];
          const state = live[key];
          return (
            <article
              key={key}
              ref={(el) => {
                items.current[index] = el;
              }}
              className={`product ${index === active ? "is-active" : ""}`}
              style={{ "--accent": ACCENT[key] } as React.CSSProperties}
            >
              <span className="product-index">{String(index + 1).padStart(2, "0")}</span>
              <h2 className="product-name">{PRODUCT_NAME[key]}</h2>
              <ul className="product-summary">
                {PAYOFFS[key].summary.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <dl className="product-facts">
                <div>
                  <dt>Risk class</dt>
                  <dd className="doto">{product?.riskClass ?? "–"}</dd>
                </div>
                <div>
                  <dt>Notes offered</dt>
                  <dd className="doto">{product?.auctionNotes ?? "–"}</dd>
                </div>
                <div>
                  <dt>Raised, USDC</dt>
                  <dd className="doto">{state ? Math.round(state.raised).toLocaleString("en-US") : "–"}</dd>
                </div>
              </dl>
              <PriceLadder feed={feed} productKey={key} clearing={state?.clearing} />
              <p className={`product-status ${feedFailed || (failed[key] && !state) ? "is-error" : ""}`}>
                {feedFailed ? "deployment data unavailable" : auctionPhase(state, failed[key])}
              </p>
              {product?.auction && (
                <p className="product-links">
                  <a href={etherscan("address", product.auction)} target="_blank" rel="noreferrer">Auction {short(product.auction)}</a>
                  <a href={etherscan("address", product.note)} target="_blank" rel="noreferrer">Note {short(product.note)}</a>
                  <a href={product.termsUrl} target="_blank" rel="noreferrer">Term sheet</a>
                </p>
              )}
              {outcomes[key]?.redemptions.length ? (
                <ul className="product-redemptions">
                  {outcomes[key]!.redemptions.map((r) => (
                    <li key={r.tx}>
                      <a href={etherscan("tx", r.tx)} target="_blank" rel="noreferrer">
                        {r.ens ?? short(r.holder)} redeemed {r.notes.toLocaleString("en-US", { maximumFractionDigits: 1 })} notes for {r.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          );
        })}
      </div>
      <div className="products-visual" style={{ "--accent": ACCENT[activeKey] } as React.CSSProperties}>
        <div className="plot">
          <div ref={anchor} className="plot-area" aria-hidden="true" />
          {spec.marks.map((mark) => (
            <span
              key={mark.label}
              className="plot-mark"
              style={mark.x !== undefined ? { left: `${toX(mark.x) * 100}%`, top: "2%" } : { left: "70%", top: `${toY(mark.y!) * 100 - 5}%` }}
            >
              {mark.label}
            </span>
          ))}
          {spec.hitLabel && <span className="plot-legend">dashed: {spec.hitLabel}</span>}
          {result?.fixings.map((f, i) => (
            <a key={f.date} href={etherscan("tx", f.tx)} target="_blank" rel="noreferrer" className={`plot-fixing ${result.event?.index === i ? "is-event" : ""}`} style={{ left: `${toX(f.ratio) * 100}%` }} title={`fixing ${i + 1}: ${(f.ratio * 100).toFixed(1)}%`}>
              <span className="plot-fixing-label">{result.event?.index === i ? `${result.event.label} · ${(f.ratio * 100).toFixed(0)}%` : `${(f.ratio * 100).toFixed(0)}%`}</span>
            </a>
          ))}
          {result?.final !== undefined && result.paid !== undefined && (
            <a
              className="plot-settle"
              style={{ left: `${toX(result.final) * 100}%`, top: `${toY(result.paid) * 100}%` }}
              href={result.settleTx ? etherscan("tx", result.settleTx) : undefined}
              target="_blank"
              rel="noreferrer"
            >
              <span className="plot-settle-label">settled {result.paid.toFixed(2)} USDC/note</span>
            </a>
          )}
          <span className="plot-axis plot-axis-x">final level / initial</span>
          <span className="plot-axis plot-axis-y">USDC per note</span>
        </div>
        <div className="progress">
          <span className="doto">{String(active + 1).padStart(2, "0")}</span>
          <span className="progress-bar">
            <span style={{ transform: `scaleX(${(active + 1) / PRODUCT_ORDER.length})` }} />
          </span>
          <span className="doto">{String(PRODUCT_ORDER.length).padStart(2, "0")}</span>
        </div>
      </div>
    </section>
  );
}
