"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Feed } from "@/lib/feed";
import { client } from "@/lib/chain";

const BLOCK_SECONDS = 12;

type Target = { label: string; at: number } | { label: string; at: null };

async function nextMilestone(feed: Feed): Promise<Target> {
  const products = Object.values(feed.products).filter((p) => p.auction);
  if (!products.length) return { label: "no live auction", at: null };
  const block = await client.getBlock();
  const now = Number(block.timestamp);
  const start = Math.min(...products.map((p) => p.auctionStartBlock ?? 0));
  const end = Math.max(...products.map((p) => p.auctionEndBlock ?? 0));
  const n = Number(block.number);
  if (n < start) return { label: "auction opens in", at: now + (start - n) * BLOCK_SECONDS };
  if (n < end) return { label: "auction closes in", at: now + (end - n) * BLOCK_SECONDS };
  const maturity = Math.max(...products.flatMap((p) => p.observationDates));
  if (now < maturity) return { label: "maturity in", at: maturity };
  return { label: "notes settled", at: null };
}

function split(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((v) => String(v).padStart(2, "0"));
}

export function Header({ feed, feedFailed }: { feed: Feed | null; feedFailed: boolean }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [now, setNow] = useState(0);
  const [chainFailed, setChainFailed] = useState(false);

  useEffect(() => {
    if (!feed) return;
    let alive = true;
    const refresh = () =>
      nextMilestone(feed)
        .then((t) => {
          if (!alive) return;
          setTarget(t);
          setChainFailed(false);
        })
        .catch(() => alive && setChainFailed(true));
    refresh();
    setNow(Date.now() / 1000);
    const chain = setInterval(refresh, 20_000);
    const tick = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => {
      alive = false;
      clearInterval(chain);
      clearInterval(tick);
    };
  }, [feed]);

  const digits = target?.at && now ? split(target.at - now) : null;

  return (
    <header className="header">
      <a className="wordmark" href="#top">S.P.E.A.R.</a>
      <div className="header-right">
        <div className="countdown" aria-live="polite">
          <span className="countdown-label">{feedFailed ? "deployment data unavailable" : chainFailed && !target ? "could not read Sepolia" : (target?.label ?? "reading Sepolia")}</span>
          {digits && (
            <span className="countdown-digits">
              {digits.map((d, i) => (
                <span key={i} className="digit-box">{d}</span>
              ))}
            </span>
          )}
        </div>
        <Link className="header-live" href="/live">Live auction →</Link>
      </div>
    </header>
  );
}
