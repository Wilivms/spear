"use client";

import { useEffect, useRef } from "react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { fieldSize, setScene } from "@/lib/field";
import { spear } from "@/lib/shapes";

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
        <p className="hero-sub">An onchain auction where only verified, mandated agents may bid.</p>
      </div>
      <div ref={anchor} className="hero-visual" aria-hidden="true" />
      <p className="hero-hint">Scroll to see the auction</p>
    </section>
  );
}
