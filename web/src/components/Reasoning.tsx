"use client";

import { ACCENT, PRODUCT_ORDER, productName, type Feed, type FeedEvent } from "@/lib/feed";

type Translation = { provider: string; model: string; ms: number; dsl?: unknown; error?: string };

function byStep(events: FeedEvent[], product: string, step: string, agent?: string) {
  return events.filter((e) => e.product === product && e.step === step && (agent === undefined || e.agent === agent));
}

export function Reasoning({ feed }: { feed: Feed | null }) {
  if (!feed) return null;
  const agents = Object.keys(feed.agents);
  return (
    <section className="reasoning">
      <h2 className="section-title">
        How each agent <em>decided</em>.
      </h2>
      <p className="section-lede">
        Three language models translate the term sheet into a payoff. The agents bid only if the translations agree and the payoff matches the note&apos;s contract on every test scenario. A seeded Monte Carlo engine prices it; no model ever states a price.
      </p>
      {PRODUCT_ORDER.map((key) => {
        const product = feed.products[key];
        if (!product) return null;
        const translate = byStep(feed.events, key, "translate").at(-1);
        const verify = byStep(feed.events, key, "verify").at(-1);
        const translations = (translate?.translations as Translation[] | undefined) ?? [];
        return (
          <article key={key} className="decision" style={{ "--accent": ACCENT[key] } as React.CSSProperties}>
            <h3 className="decision-name">{productName(key)}</h3>
            <div className="decision-grid">
              <div className="decision-block">
                <h4>Translation vote</h4>
                <ul className="votes">
                  {translations.map((t) => (
                    <li key={t.provider} className={t.dsl ? "is-ok" : "is-off"}>
                      <span>{t.model}</span>
                      <span className="mono-dim">{t.dsl ? `${(t.ms / 1000).toFixed(1)} s` : t.error?.split(":")[0] ?? "no answer"}</span>
                    </li>
                  ))}
                </ul>
                <p className="decision-verdict">{translate?.reason ?? "not run yet"}</p>
                {translate?.dsl !== undefined && (
                  <details>
                    <summary>Agreed payoff</summary>
                    <pre>{JSON.stringify(translate.dsl, null, 2)}</pre>
                  </details>
                )}
              </div>
              <div className="decision-block">
                <h4>Check against the contract</h4>
                <p className="decision-big doto">{verify?.scenarios ? String(verify.scenarios) : "–"}</p>
                <p className="decision-verdict">{verify?.reason ?? "not run yet"}</p>
              </div>
              <div className="decision-block decision-agents">
                <h4>Agents</h4>
                {agents.map((agent) => {
                  const price = byStep(feed.events, key, "price", agent).at(-1);
                  const plan = byStep(feed.events, key, "plan", agent).at(-1);
                  const bid = byStep(feed.events, key, "bid", agent).at(-1);
                  const valuation = price?.valuation as { fairValue: number; stdError: number } | undefined;
                  return (
                    <div key={agent} className="agent-line">
                      <span className="agent-name">{feed.agents[agent].ens}</span>
                      <span className="mono-dim">{valuation ? `fair ${valuation.fairValue.toFixed(2)} ± ${valuation.stdError.toFixed(2)}` : "no price"}</span>
                      <span>{bid ? (bid.ok ? "bid accepted" : String(bid.reason)) : plan?.reason ?? "–"}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
