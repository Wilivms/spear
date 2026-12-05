"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BUDGET_RANGE, ISSUER_MARKUP, ISSUER_SOURCE, etherscanAddress, etherscanTx, fairValues, replay, type NoteDecision, type ReplayData } from "@agents/replay";
import run5 from "@/lib/demo/run5.json";

const data = run5 as unknown as ReplayData;
const CODE = "https://github.com/Wilivms/spear/blob/main/agents/src";
const RISK_LABELS: Record<number, string> = {
  1: "1 · capital-protected note only",
  2: "2 · also the shark fin",
  3: "3 · also the knock-in reverse convertible",
};

const usd = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${usd(Math.abs(x))}`;
const maxPrice = (d: NoteDecision) => {
  if (d.plan.action !== "bid") return "";
  const sent = usd(d.plan.maxPriceUsdc);
  return sent === usd(d.limit) ? `at max ${sent}` : `at max ${sent} (limit rounded down to the auction tick)`;
};
const utc = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

function Decision({ d }: { d: NoteDecision }) {
  const note = data.notes.find((n) => n.key === d.key)!;
  const fixings = data.fixings.filter((f) => note.observationDates.includes(f.date));
  return (
    <li className="demo-note">
      <div className="demo-note-head">
        <h3>{d.name}</h3>
        <span className="live-dim">risk class {d.riskClass}</span>
      </div>
      <dl className="live-facts is-wide">
        <div>
          <dt>your agent&apos;s fair value</dt>
          <dd>{usd(d.fairValue)}</dd>
        </div>
        <div>
          <dt>limit (fair value − margin)</dt>
          <dd>{usd(d.limit)}</dd>
        </div>
        <div>
          <dt>run 5 clearing price</dt>
          <dd>
            <a href={etherscanAddress(note.auction)} target="_blank" rel="noreferrer">
              {usd(d.clearing)}
            </a>
          </dd>
        </div>
        <div>
          <dt>paid at maturity, per note</dt>
          <dd>
            <a href={etherscanTx(note.settle.tx)} target="_blank" rel="noreferrer">
              {usd(note.settle.paid)}
            </a>
          </dd>
        </div>
      </dl>
      {d.plan.action === "abstain" ? (
        <p className="demo-verdict">
          <b>Abstains.</b> {d.plan.reason}.
        </p>
      ) : d.filled ? (
        <p className="demo-verdict is-filled">
          <b>Bids {usd(Number(d.plan.amount) / 1e6)} USDC {maxPrice(d)}: filled</b> at the clearing price. {d.notes.toFixed(4)} notes for {usd(d.paid)} USDC, redeemed for {usd(d.recovered)}: P&amp;L {signed(d.pnl)} USDC. The same notes at the typical issuer price ({usd(d.issuerPrice)}) would have cost {usd(d.issuerCost)}: P&amp;L {signed(d.issuerPnl)}.
        </p>
      ) : (
        <p className="demo-verdict is-missed">
          <b>Bids {usd(Number(d.plan.amount) / 1e6)} USDC {maxPrice(d)}: not filled.</b> The auction cleared at {usd(d.clearing)}, above your limit; the USDC comes back.
        </p>
      )}
      <p className="live-dim demo-fixings">
        Fixings used:{" "}
        {fixings.map((f, i) => (
          <span key={f.tx}>
            {i > 0 && " · "}
            <a href={etherscanTx(f.tx)} target="_blank" rel="noreferrer">
              {f.percent}% on {utc(f.date)}
            </a>
          </span>
        ))}
      </p>
    </li>
  );
}

export function Demo() {
  const [budget, setBudget] = useState(1_000);
  const [risk, setRisk] = useState(2);
  const [margin, setMargin] = useState(150);
  const fair = useMemo(() => fairValues(data), []);
  const result = useMemo(() => replay(data, { budgetUsdc: budget, maxRiskClass: risk, marginBps: margin }, fair), [budget, risk, margin, fair]);
  const anyFilled = result.decisions.some((d) => d.filled);

  return (
    <main className="live demo">
      <header className="live-top">
        <Link href="/" className="live-brand">
          S.P.E.A.R.
        </Link>
        <span className="live-note">
          <Link href="/live">/live</Link> · no wallet on this page
        </span>
      </header>

      <p className="demo-banner">Replay of run 5 with your mandate. Real agent code, real prices and fixings from Sepolia. Nothing is sent onchain.</p>

      <section className="live-intro">
        <h1 className="section-title">
          Delegate to an <em>agent</em>.
        </h1>
        <p className="section-lede">
          Write the mandate an investor would put in ENS. The agent checks it, prices each note with its Monte Carlo engine on the payoff its LLMs agreed on in run 5, sets its limit and bids. The bids are then matched against the real clearing prices of run 5 and settled on the real fixings.
        </p>
      </section>

      <section className="live-block">
        <h2 className="live-heading">Your mandate</h2>
        <form className="demo-form" onSubmit={(e) => e.preventDefault()}>
          <label>
            <span>
              Budget <b>{budget.toLocaleString("en-US")} USDC</b>
            </span>
            <input type="range" min={BUDGET_RANGE.min} max={BUDGET_RANGE.max} step={100} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
          </label>
          <label>
            <span>Maximum risk class</span>
            <select value={risk} onChange={(e) => setRisk(Number(e.target.value))}>
              {[1, 2, 3].map((r) => (
                <option key={r} value={r}>
                  {RISK_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              Margin under fair value <b>{margin} bps</b>
            </span>
            <input type="range" min={0} max={500} step={25} value={margin} onChange={(e) => setMargin(Number(e.target.value))} />
          </label>
        </form>
        <p className="live-dim demo-fixed">
          Fixed, as for alpha in run 5: volatility {data.market.vol * 100}%, rate {data.market.rate * 100}%, {data.paths.toLocaleString("en-US")} antithetic paths, seed {data.seed}, maturities compressed {data.timeScale}×. The agent splits the budget evenly across the three notes ({result.perNoteBudget.toLocaleString("en-US")} USDC each), as alpha bid 10,000 per note under a 50,000 mandate.
        </p>
      </section>

      <section className="live-block">
        <h2 className="live-heading">What your agent does</h2>
        <ol className="demo-notes">
          {result.decisions.map((d) => (
            <Decision key={d.key} d={d} />
          ))}
        </ol>
      </section>

      <section className="live-block">
        <h2 className="live-heading">Result</h2>
        <dl className="live-facts">
          <div>
            <dt>paid in the auctions</dt>
            <dd>{usd(result.paid)} USDC</dd>
          </div>
          <div>
            <dt>redeemed at maturity</dt>
            <dd>{usd(result.recovered)} USDC</dd>
          </div>
          <div>
            <dt>P&amp;L</dt>
            <dd className={result.pnl < 0 ? "live-bad" : "live-ok"}>{signed(result.pnl)} USDC</dd>
          </div>
          <div>
            <dt>same notes at the typical issuer price</dt>
            <dd>{usd(result.issuerCost)} USDC</dd>
          </div>
          <div>
            <dt>P&amp;L at the issuer price</dt>
            <dd className={result.issuerPnl < 0 ? "live-bad" : "live-ok"}>{signed(result.issuerPnl)} USDC</dd>
          </div>
          <div>
            <dt>saved against the issuer price</dt>
            <dd>{usd(result.issuerCost - result.paid)} USDC</dd>
          </div>
        </dl>
        {result.decisions.flatMap((d) =>
          d.plan.action === "abstain"
            ? [
                <p key={d.key} className="live-dim demo-fixed">
                  {result.perNoteBudget.toLocaleString("en-US")} USDC unused: {d.name} {d.plan.reason.startsWith("risk class") ? "outside the mandate" : `(${d.plan.reason})`}
                </p>,
              ]
            : [],
        )}
        {!anyFilled && <p className="live-dim demo-fixed">No order filled with this mandate: nothing paid, nothing at risk.</p>}
      </section>

      <section className="live-block demo-assumptions">
        <h2 className="live-heading">Assumptions</h2>
        <ul className="live-log">
          <li>An order fills when its limit is at or above the run 5 clearing price, and pays that price. The budget is capped at {BUDGET_RANGE.max.toLocaleString("en-US")} USDC, small against the 133 notes offered per auction, so it is assumed not to move the clearing price.</li>
          <li>
            Typical issuer price: your agent&apos;s fair value plus {ISSUER_MARKUP * 100}%. {ISSUER_SOURCE.cite}: {ISSUER_SOURCE.claim} (
            <a href={ISSUER_SOURCE.url} target="_blank" rel="noreferrer">
              DOI
            </a>
            ).
          </li>
          <li>
            Fair values come from the agent&apos;s own model, which is not calibrated: flat volatility, no smile, no issuer credit risk. See e) in{" "}
            <a href="https://github.com/Wilivms/spear#demo-choices-and-limits" target="_blank" rel="noreferrer">
              Demo choices and limits
            </a>
            .
          </li>
          <li>
            Code run in your browser:{" "}
            <a href={`${CODE}/plan.ts`} target="_blank" rel="noreferrer">
              plan.ts
            </a>{" "}
            (the agent&apos;s mandate check, limit and size),{" "}
            <a href={`${CODE}/pricer.ts`} target="_blank" rel="noreferrer">
              pricer.ts
            </a>{" "}
            and{" "}
            <a href={`${CODE}/replay.ts`} target="_blank" rel="noreferrer">
              replay.ts
            </a>
            , on data exported from the{" "}
            <a href={`https://github.com/Wilivms/spear/blob/main/agents/logs/${data.runId}.jsonl`} target="_blank" rel="noreferrer">
              run 5 log
            </a>
            .
          </li>
        </ul>
      </section>
    </main>
  );
}
