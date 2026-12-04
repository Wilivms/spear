"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

export function Cursor() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dot = ref.current;
    if (!dot || window.matchMedia("(pointer: coarse)").matches) return;
    document.documentElement.classList.add("has-cursor");
    const x = gsap.quickTo(dot, "x", { duration: 0.35, ease: "power3" });
    const y = gsap.quickTo(dot, "y", { duration: 0.35, ease: "power3" });
    const move = (event: PointerEvent) => {
      x(event.clientX);
      y(event.clientY);
      const interactive = (event.target as HTMLElement).closest("a, button, summary");
      dot.classList.toggle("is-active", Boolean(interactive));
    };
    window.addEventListener("pointermove", move);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.classList.remove("has-cursor");
    };
  }, []);

  return <div ref={ref} className="cursor" aria-hidden="true" />;
}
