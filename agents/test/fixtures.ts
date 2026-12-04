import type { PayoffDsl } from "../src/dsl.js";

export const CPN: PayoffDsl = {
  denominationUsdc: 100,
  observationCount: 1,
  couponBps: 0,
  protectionBps: 10_000,
  participationBps: 7_000,
  capBps: null,
  knockIn: null,
  knockOut: null,
};

export const KIRC: PayoffDsl = {
  denominationUsdc: 100,
  observationCount: 3,
  couponBps: 800,
  protectionBps: 10_000,
  participationBps: 0,
  capBps: null,
  knockIn: { barrierBps: 6_000, strikeBps: 10_000, observedOn: "every_observation" },
  knockOut: null,
};

export const FIN: PayoffDsl = {
  denominationUsdc: 100,
  observationCount: 3,
  couponBps: 0,
  protectionBps: 10_000,
  participationBps: 10_000,
  capBps: null,
  knockIn: null,
  knockOut: { levelBps: 13_000, rebateBps: 500, observedOn: "every_observation" },
};
