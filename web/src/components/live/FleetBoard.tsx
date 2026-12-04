"use client";

import { useEffect, useRef, useState } from "react";
import { etherscan, type Feed } from "@/lib/feed";
import { client } from "@/lib/chain";
import { classify, currentStatus, fleetFromBlock, fleetNames, locateFleet, statusLogs, type FleetMember, type StatusEntry } from "@/lib/fleet";

const POLL_MS = 4_000;
const LABEL: Record<StatusEntry["kind"], string> = { accepted: "bid accepted", refused: "bid refused", abstained: "abstained", other: "status" };

function when(time?: number) {
  if (!time) return "";
  const d = new Date(time * 1000);
  return `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} · ${d.toLocaleTimeString("en-GB", { hour12: false })}`;
}

function Entry({ entry, main }: { entry: StatusEntry; main?: boolean }) {
  return (
    <div className={main ? "fleet-entry is-main" : "fleet-entry"}>
      <span className={`fleet-kind is-${entry.kind}`}>{LABEL[entry.kind]}</span>
      {entry.product && <span className="fleet-product">{entry.product}</span>}
      {entry.reason && <span className="fleet-reason">{entry.reason}</span>}
      {entry.kind === "other" && <span className="fleet-reason">{entry.text}</span>}
      <span className="fleet-meta">
        {entry.time ? when(entry.time) : "time unknown"}
        {entry.tx && (
          <>
            {" · "}
            <a href={etherscan("tx", entry.tx)} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          </>
        )}
      </span>
    </div>
  );
}

export function FleetBoard({ feed }: { feed: Feed }) {
  const [members, setMembers] = useState<FleetMember[]>(fleetNames(feed).map((name) => ({ name, current: "", history: [] })));
  const [block, setBlock] = useState<bigint>();
  const [failed, setFailed] = useState(false);
  const scanned = useRef<bigint>(0n);
  const located = useRef<{ name: string; resolver?: `0x${string}` }[]>([]);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const head = await client.getBlockNumber();
        if (!located.current.length) located.current = await locateFleet(fleetNames(feed));
        if (head === scanned.current) return;
        const from = scanned.current ? scanned.current + 1n : fleetFromBlock(feed, head);
        const updates = await Promise.all(
          located.current.map(async ({ name, resolver }) => {
            if (!resolver) return { name, current: "", fresh: [] as StatusEntry[], error: "no resolver in ENSv2" };
            const [current, fresh] = await Promise.all([currentStatus(resolver, name), statusLogs(resolver, from, head)]);
            return { name, resolver, current, fresh, error: undefined };
          }),
        );
        if (!alive) return;
        scanned.current = head;
        setBlock(head);
        setFailed(false);
        setMembers((previous) =>
          updates.map((u) => {
            const before = previous.find((m) => m.name === u.name)?.history ?? [];
            return { name: u.name, resolver: u.resolver, current: u.current, history: [...before, ...u.fresh], error: u.error };
          }),
        );
      } catch {
        if (alive) setFailed(true);
      } finally {
        busy = false;
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [feed]);

  return (
    <section className="live-block">
      <h2 className="live-heading">3 · Fleet board</h2>
      <p className="live-dim fleet-lede">
        Each agent writes the outcome of every decision to the <code className="live-code">agent-status</code> text record of its ENS name, through its Bloxchain account. Read from Sepolia {block ? `at block ${block}` : "…"}
        {failed && <span className="live-bad"> · could not reach Sepolia, retrying</span>}
      </p>
      <div className="fleet-grid">
        {members.map((m) => {
          const latest = m.history.at(-1);
          const current: StatusEntry | undefined = latest && latest.text === m.current ? latest : m.current ? { text: m.current, ...classify(m.current), block: 0n } : undefined;
          const earlier = (latest && latest.text === m.current ? m.history.slice(0, -1) : m.history).slice(-3).reverse();
          return (
            <article key={m.name} className={`fleet-card${current ? ` is-${current.kind}` : ""}`}>
              <h3 className="fleet-name">{m.name}</h3>
              {m.error ? <p className="live-bad">{m.error}</p> : current ? <Entry entry={current} main /> : <p className="live-dim">{block ? "no status written yet" : "reading ENS…"}</p>}
              {earlier.length > 0 && (
                <div className="fleet-earlier">
                  {earlier.map((e) => (
                    <Entry key={`${e.tx}-${e.text}`} entry={e} />
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
