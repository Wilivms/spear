import type { ProductKey } from "./feed";

export type PayoffSpec = {
  key: ProductKey;
  curve: (final: number, pathHit: boolean) => number;
  marks: { label: string; x?: number; y?: number }[];
  hitLabel?: string;
  summary: string[];
};

export const PAYOFFS: Record<ProductKey, PayoffSpec> = {
  cpn: {
    key: "cpn",
    curve: (f) => 100 + 70 * Math.max(0, f - 1),
    marks: [{ label: "100% floor", y: 100 }, { label: "initial level", x: 1 }],
    summary: ["100% of capital back", "70% of any rise, no cap", "one observation, at maturity"],
  },
  kirc: {
    key: "kirc",
    curve: (f, hit) => (hit && f < 1 ? 100 * f : 100) + 8,
    marks: [{ label: "barrier 60%", x: 0.6 }, { label: "strike 100%", x: 1 }],
    hitLabel: "after a barrier event",
    summary: ["8% coupon, paid in every case", "capital at risk below the 60% barrier", "three observations, the last at maturity"],
  },
  fin: {
    key: "fin",
    curve: (f, hit) => (hit || f >= 1.3 ? 105 : 100 + 100 * Math.max(0, f - 1)),
    marks: [{ label: "knock-out 130%", x: 1.3 }, { label: "rebate 105", y: 105 }],
    hitLabel: "after a knock-out",
    summary: ["100% of capital back", "100% of the rise up to 130%", "105 flat once 130% is touched"],
  },
};
