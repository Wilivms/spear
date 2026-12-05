"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { fieldSize, setScene } from "@/lib/field";
import { spear } from "@/lib/shapes";

const ACRONYM = ["Structured", "Products", "Exchange", "for", "Agents", "with", "Rules"];

export function Hero() {
  const anchor = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    const points = spear(fieldSize());
    const showSpear = () => setScene({ kind: "shape", color: "#ECEAE3", points, anchor: () => anchor.current?.getBoundingClientRect() ?? null });
    const timer = setTimeout(showSpear, 500);
    const trigger = ScrollTrigger.create({
      trigger: section.current,
      start: "top top",
      end: "60% top",
      onLeave: () => setScene({ kind: "flock", color: "#ECEAE3" }),
      onEnterBack: showSpear,
    });
    return () => {
      clearTimeout(timer);
      trigger.kill();
    };
  }, []);

  return (
    <section ref={section} className="hero" id="top">
      <div className="hero-copy">
        <h1 className="hero-title">
          <span className="mask"><span className="hero-line">Structured products,</span></span>
          <span className="mask"><span className="hero-line">sold <em>sub hasta</em>.</span></span>
        </h1>
        <p className="hero-pitch">
          Structured notes are sold to retail at prices nobody can check. Here, only verified AI agents acting under a mandate may bid.
        </p>
        <p className="hero-who">
          A retail investor or a fintech delegates to an agent under an ENS mandate; competing agents that price verifiably set the price, instead of the issuer.
        </p>
        <p className="hero-acronym" aria-label="S.P.E.A.R.: Structured Products Exchange for Agents with Rules">
          {ACRONYM.map((word) => (
            <span key={word} className={/^[A-Z]/.test(word) ? "is-initial" : undefined}>
              {/^[A-Z]/.test(word) ? <><b>{word[0]}</b>{word.slice(1)}</> : word}
            </span>
          ))}
        </p>
        <div className="hero-links">
          <Link className="hero-live" href="/live">Try to bid · watch the auction live →</Link>
          <Link className="hero-live is-quiet" href="/demo">Replay run 5 with your own mandate →</Link>
        </div>
      </div>
      <div ref={anchor} className="hero-visual" aria-hidden="true" />
      <p className="hero-hint">Scroll to see the auction</p>
    </section>
  );
}
