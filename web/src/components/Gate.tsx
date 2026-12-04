"use client";

import { useEffect, useMemo, useRef } from "react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { etherscan, productName, txHash, type Feed, type FeedEvent } from "@/lib/feed";
import { setScene } from "@/lib/field";

type Row = { agent: string; ens: string; product: string; amount?: number; price?: number; ok: boolean; reason: string; tx?: string; kind: "bid" | "abstain" | "transfer" };

export function buildRows(feed: Feed | null): Row[] {
  if (!feed) return [];
  const plans = new Map<string, FeedEvent>();
  const rows: Row[] = [];
  const ens = (agent?: string) => (agent && feed.agents[agent]?.ens) || agent || "";
  for (const e of feed.events) {
    const id = `${e.agent}/${e.product}`;
    if (e.step === "plan") {
      plans.set(id, e);
      const plan = e.plan as { action: string } | undefined;
      if (plan?.action === "abstain" && e.agent) {
        rows.push({ agent: e.agent, ens: ens(e.agent), product: e.product ?? "", ok: true, reason: `abstained: ${e.reason}`, kind: "abstain" });
      }
    }
    if (e.step === "bid" && e.agent && e.sent !== false && txHash(e)) {
      const plan = plans.get(id)?.plan as { amount?: string; maxPriceUsdc?: number } | undefined;
      rows.push({
        agent: e.agent,
        ens: ens(e.agent),
        product: e.product ?? "",
        amount: plan?.amount ? Number(plan.amount) / 1e6 : undefined,
        price: plan?.maxPriceUsdc,
        ok: Boolean(e.ok),
        reason: e.ok ? "accepted by the hook" : String(e.reason ?? "").replace(/^rejected: /, ""),
        tx: txHash(e),
        kind: "bid",
      });
    }
    if (e.step === "exfiltrate" && e.agent) {
      rows.push({ agent: e.agent, ens: ens(e.agent), product: "usdc", ok: Boolean(e.ok), reason: String(e.reason ?? "").replace(/^blocked by Bloxchain: /, "Bloxchain: "), tx: txHash(e), kind: "transfer" });
    }
  }
  return rows;
}

export function Gate({ feed }: { feed: Feed | null }) {
  const anchor = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const rows = useMemo(() => buildRows(feed), [feed]);
  const sent = rows.filter((r) => r.kind !== "abstain");
  const rejectShare = sent.length ? sent.filter((r) => !r.ok).length / sent.length : 0.3;

  useEffect(() => {
    const trigger = ScrollTrigger.create({
      trigger: section.current,
      start: "top 60%",
      end: "bottom 40%",
      onEnter: () => setScene({ kind: "gate", color: "#ECEAE3", rejectShare, anchor: () => anchor.current?.getBoundingClientRect() ?? null }),
      onEnterBack: () => setScene({ kind: "gate", color: "#ECEAE3", rejectShare, anchor: () => anchor.current?.getBoundingClientRect() ?? null }),
      onLeave: () => setScene({ kind: "flock", color: "#ECEAE3" }),
      onLeaveBack: () => undefined,
    });
    return () => trigger.kill();
  }, [rejectShare]);

  return (
    <section ref={section} className="gate">
      <div className="gate-head">
        <h2 className="section-title">
          The gate is the <em>validation hook</em>.
        </h2>
        <p className="section-lede">
          Every bid calls the hook before the auction accepts it. The hook reads the bidder&apos;s ENS name, checks that it resolves to a Bloxchain account owned by the same principal, then enforces the mandate stored in ENS. Bloxchain governs everything else the agent may sign.
        </p>
      </div>
      <div className="gate-body">
        <div className="gate-left">
          <div ref={anchor} className="gate-visual" aria-hidden="true">
            <span className="gate-line" />
            <span className="gate-label gate-label-in">bids sent</span>
            <span className="gate-label gate-label-hook">hook</span>
            <span className="gate-label gate-label-out">order book</span>
          </div>
          <ul className="gate-legend">
            <li><i className="gate-dot" /> a bid on its way to the auction</li>
            <li><i className="gate-bar" /> the validation hook: checks ENS name, account and mandate</li>
            <li><i className="gate-dot is-refused" /> a bid the hook refuses, sent back (the ✕ rows)</li>
            <li><i className="gate-dot is-passed" /> right of the line: accepted bids entering the order book</li>
          </ul>
        </div>
        <ol className="feed">
          {rows.length === 0 && <li className="feed-empty">The agents have not bid yet. This feed fills from the decision log of the last run.</li>}
          {rows.map((row, i) => (
            <li key={i} className={`feed-row ${row.kind === "abstain" ? "is-abstain" : row.ok ? "is-ok" : "is-rejected"}`}>
              <span className="feed-mark" aria-label={row.ok ? "allowed" : "rejected"}>{row.kind === "abstain" ? "–" : row.ok ? "✓" : "✕"}</span>
              <span className="feed-who">{row.ens}</span>
              <span className="feed-what">
                {row.kind === "transfer"
                  ? "tries to send USDC to an outside address"
                  : row.kind === "abstain"
                    ? productName(row.product)
                    : `${productName(row.product)}, ${row.amount?.toLocaleString("en-US") ?? "?"} USDC at ≤ ${row.price?.toFixed(2) ?? "?"}`}
              </span>
              <span className="feed-why">{row.reason}</span>
              {row.tx && (
                <a className="feed-tx" href={etherscan("tx", row.tx)} target="_blank" rel="noreferrer">
                  tx
                </a>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
