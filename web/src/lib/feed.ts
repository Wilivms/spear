export type FeedEvent = {
  ts: string;
  step: string;
  agent?: string;
  product?: string;
  ok?: boolean;
  reason?: string;
  tx?: string;
  hash?: string;
  [key: string]: unknown;
};

export type FeedProduct = {
  key: string;
  name: string;
  termSheet: string;
  termsUrl: string;
  note: string;
  payoff: string;
  hook: string;
  auction?: string;
  riskClass: number;
  observationDates: number[];
  auctionStartBlock?: number;
  auctionEndBlock?: number;
  auctionNotes?: number;
  floorUsdc?: number;
  expectedDemandUsdc?: number;
};

export type FeedAgent = { name: string; ens: string; account: string; erc8004Id: string };

export type Feed = {
  network: string;
  exportedAt: string;
  issuer: string;
  oracle: string;
  initialLevel: number;
  strikeDate: number;
  timeScale: number;
  demo?: { runId: string; startedAt: string; vol: number; path: Record<string, string>; steps: Record<string, unknown> };
  products: Record<string, FeedProduct>;
  agents: Record<string, FeedAgent>;
  events: FeedEvent[];
};

export const PRODUCT_ORDER = ["cpn", "kirc", "fin"] as const;
export type ProductKey = (typeof PRODUCT_ORDER)[number];

export const PRODUCT_NAME: Record<ProductKey, string> = {
  cpn: "Capital-Protected Note",
  kirc: "Knock-In Reverse Convertible",
  fin: "Shark-Fin Note",
};

export const productName = (key: string) => PRODUCT_NAME[key as ProductKey] ?? key;

export const ACCENT: Record<ProductKey, string> = {
  cpn: "#C9A36A",
  kirc: "#D9534A",
  fin: "#5FB8B0",
};

export const etherscan = (kind: "tx" | "address", value: string) => `https://sepolia.etherscan.io/${kind}/${value}`;

export const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;

export async function loadFeed(): Promise<Feed> {
  const response = await fetch("/data/feed.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`feed.json ${response.status}`);
  return response.json();
}

export function txHash(event: FeedEvent): string | undefined {
  if (typeof event.hash === "string") return event.hash;
  if (typeof event.tx === "string") return event.tx.split("/").at(-1);
  return undefined;
}

export function fairValues(feed: Feed, product: string): number[] {
  const priced = feed.events.filter((e) => e.step === "price" && e.product === product && e.agent);
  const bidders = new Set(feed.events.filter((e) => e.step === "bid" && e.product === product && e.ok).map((e) => e.agent));
  const pick = bidders.size ? priced.filter((e) => bidders.has(e.agent)) : priced;
  const latest = new Map<string, number>();
  for (const e of pick) {
    const value = (e.valuation as { fairValue?: number } | undefined)?.fairValue;
    if (typeof value === "number") latest.set(e.agent!, value);
  }
  return [...latest.values()].sort((a, b) => a - b);
}

export const pct = (value: number, reference: number) => {
  const gap = (value / reference - 1) * 100;
  return `${gap >= 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)}%`;
};

export type Outcome = {
  fixings: { date: number; ratio: number }[];
  event?: { label: string; ratio: number; index: number };
  final?: number;
  paid?: number;
  settleTx?: string;
};

const BARRIERS: Partial<Record<ProductKey, { label: string; hit: (ratio: number) => boolean }>> = {
  fin: { label: "knocked out", hit: (r) => r >= 1.3 },
  kirc: { label: "knocked in", hit: (r) => r <= 0.6 },
};

export function outcome(feed: Feed, key: ProductKey): Outcome {
  const product = feed.products[key];
  const initial = Number(feed.initialLevel);
  const posted = new Map(feed.events.filter((e) => e.step === "fixing").map((e) => [Number(e.date), Number(e.level)]));
  const dates = [...new Set((product?.observationDates ?? []).map(Number))].sort((a, b) => a - b);
  const fixings = dates.filter((d) => posted.has(d)).map((date) => ({ date, ratio: posted.get(date)! / initial }));
  const barrier = BARRIERS[key];
  const index = barrier ? fixings.findIndex((f) => barrier.hit(f.ratio)) : -1;
  const settle = feed.events.find((e) => e.step === "settle" && e.product === key);
  return {
    fixings,
    event: barrier && index >= 0 ? { label: barrier.label, ratio: fixings[index].ratio, index } : undefined,
    final: fixings.length === dates.length && fixings.length ? fixings.at(-1)!.ratio : undefined,
    paid: settle ? Number(settle.paid) / 1e6 : undefined,
    settleTx: settle ? txHash(settle) : undefined,
  };
}
