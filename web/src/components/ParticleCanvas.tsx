"use client";

import { useEffect, useRef } from "react";
import { Field, registerField } from "@/lib/field";

export function ParticleCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const field = new Field(canvas, reduced);
    registerField(field);
    const stop = field.start();
    const onResize = () => field.resize();
    const onMove = (event: PointerEvent) => field.setPointer(event.clientX, event.clientY);
    const onLeave = () => field.setPointer(-9999, -9999);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove);
    document.addEventListener("pointerleave", onLeave);
    return () => {
      stop();
      registerField(null);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={ref} className="field" aria-hidden="true" />;
}
