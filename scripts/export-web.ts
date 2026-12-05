import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { MARKET_DEPLOYMENTS_PATH, NETWORK, ROOT, loadDeployments, redact } from "./lib/env.js";

const PRODUCT_NAMES: Record<string, string> = {
  cpn: "Capital-Protected Note",
  kirc: "Knock-In Reverse Convertible",
  fin: "Shark-Fin Note",
};

function latestRun(prefix: string, runId?: string) {
  const dir = resolve(ROOT, "agents", "logs");
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith(".jsonl")).sort();
  const file = runId ? `${runId}.jsonl` : files.at(-1);
  return file && existsSync(resolve(dir, file)) ? resolve(dir, file) : undefined;
}

const readEvents = (file?: string) => (file ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);

function describe(products: Record<string, any>) {
  return Object.fromEntries(
    Object.entries<any>(products ?? {}).map(([key, p]) => [
      key,
      {
        key,
        name: PRODUCT_NAMES[key] ?? key,
        termSheet: readFileSync(resolve(ROOT, p.termsFile), "utf8"),
        termsUrl: `https://github.com/Wilivms/spear/blob/main/${p.termsFile}`,
        ...p,
      },
    ]),
  );
}

function marketSeries() {
  if (!existsSync(MARKET_DEPLOYMENTS_PATH)) return undefined;
  const m = JSON.parse(readFileSync(MARKET_DEPLOYMENTS_PATH, "utf8"));
  if (m.oracleKind !== "chainlink" || !m.products) return undefined;
  const runId = m.demo?.runId;
  const file = runId ? latestRun(NETWORK, runId) : undefined;
  return {
    runId,
    oracle: m.oracle,
    priceFeed: m.priceFeed,
    initialLevel: m.initialLevel,
    strikeDate: m.strikeDate,
    observationDates: [...new Set(Object.values<any>(m.products).flatMap((p) => p.observationDates.map(Number)))].sort((a, b) => a - b),
    products: describe(m.products),
    events: readEvents(file),
    secondary: secondaryOf(m),
  };
}

function secondaryOf(m: any) {
  const pools = Object.fromEntries(
    Object.entries<any>(m.products)
      .filter(([key]) => m.demo?.steps?.[`pool-${key}`]?.poolId)
      .map(([key, p]) => [key, { poolId: m.demo.steps[`pool-${key}`].poolId, note: p.note, seedTx: m.demo.steps[`pool-${key}`].liquidityTx }]),
  );
  if (!Object.keys(pools).length) return undefined;
  const fromBlock = Math.min(...Object.values<any>(m.products).map((p) => Number(p.auctionEndBlock ?? 0)));
  return { poolBuyer: m.poolBuyer, fromBlock, pools };
}

function main() {
  const d = loadDeployments();
  const network = NETWORK;
  const logFile = latestRun(network, d.demo?.runId);
  const events = readEvents(logFile);
  const products = describe(d.products);
  const agents = Object.fromEntries(
    Object.entries<any>(d.agents ?? {}).map(([name, a]) => [name, { name, ens: a.ens, account: a.account, erc8004Id: a.erc8004Id }]),
  );
  const feed = {
    network,
    exportedAt: new Date().toISOString(),
    chainId: d.chainId,
    issuer: d.issuer,
    oracle: d.oracle,
    initialLevel: d.initialLevel,
    strikeDate: d.strikeDate,
    timeScale: d.timeScale ?? d.demo?.timeScale ?? 1,
    demo: d.demo ? { runId: d.demo.runId, startedAt: d.demo.startedAt, vol: d.demo.vol, path: d.demo.path, steps: d.demo.steps } : undefined,
    products,
    sandbox: d.sandbox,
    market: marketSeries(),
    agents,
    events,
  };
  const out = resolve(ROOT, "web", "public", "data");
  mkdirSync(out, { recursive: true });
  const text = JSON.stringify(feed, null, 1) + "\n";
  if (redact(text) !== text) throw new Error("feed.json would contain an RPC key: not written");
  writeFileSync(resolve(out, "feed.json"), text);
  console.log(`exported ${events.length} events from ${logFile ?? "no log"} to web/public/data/feed.json`);
}

main();
