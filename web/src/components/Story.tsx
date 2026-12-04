"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

const TEXT = [
  { t: "In Rome, public auctions were held " },
  { t: "under the spear", mark: true },
  { t: ", a hasta planted in the forum to say the sale carried the authority of the state. S.P.E.A.R. plants one onchain. Three structured notes are sold through Uniswap continuous clearing auctions, and the only bidders let through the gate are " },
  { t: "verified agents", mark: true },
  { t: ": a Bloxchain account owned by a human principal, an ENS name that points to it, each acting " },
  { t: "under a mandate", mark: true },
  { t: " written in ENS by that principal and checked by the auction itself before any bid is accepted." },
];

export function Story() {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el?.classList.add("is-static");
      return;
    }
    const words = el.querySelectorAll(".word");
    const marks = el.querySelectorAll(".mark");
    const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: "top 75%", end: "bottom 35%", scrub: true } });
    tl.to(words, { opacity: 1, stagger: 0.05, ease: "none" }, 0);
    marks.forEach((mark) => {
      const first = mark.querySelector(".word");
      const index = Array.prototype.indexOf.call(words, first);
      tl.to(mark, { "--mark": 1, duration: 0.3, ease: "none" }, index * 0.05);
    });
    return () => {
      tl.scrollTrigger?.kill();
      tl.kill();
    };
  }, []);

  return (
    <section className="story">
      <p ref={ref} className="story-text">
        {TEXT.map((chunk, i) => {
          const words = chunk.t.split(/(\s+)/).map((w, j) => (w.trim() ? <span key={j} className="word">{w}</span> : w));
          return chunk.mark ? (
            <span key={i} className="mark">{words}</span>
          ) : (
            <span key={i}>{words}</span>
          );
        })}
      </p>
    </section>
  );
}
