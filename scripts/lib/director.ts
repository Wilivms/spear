import { writeFileSync } from "node:fs";
import { getAddress, parseAbi, type Address, type Hex } from "viem";
import { publicClient, redact, txUrl } from "./env.js";

export type Cue = { n: number; local: string; utc: string; kind: string; label: string; page: string; product?: string; agent?: string; tx?: string; links?: string[] };

const PAGE = { live: "/live", auction: "/live, section 2", passport: "/live, section 3", site: "/ (payoff plots)", terminal: "terminal", etherscan: "Etherscan (link in the terminal)" } as const;
const NAMES: Record<string, string> = { cpn: "CAPITAL-PROTECTED NOTE", fin: "SHARK-FIN NOTE", kirc: "KNOCK-IN REVERSE CONVERTIBLE" };
const barrierAbi = parseAbi(["function knockOutBps() view returns (uint256)", "function barrierBps() view returns (uint256)"]);

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
export const localTime = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;

export const formatDuration = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return s >= 60 ? `${Math.floor(s / 60)} min ${pad(s % 60)} s` : `${s} s`;
};

export function banner(title: string, page?: string, links: string[] = []) {
  const lines = [redact(title).toUpperCase(), ...(page ? [`→ ${redact(page)}`] : [])];
  const width = Math.max(...lines.map((l) => l.length)) + 6;
  const bar = "█".repeat(width);
  const below = links.map((l) => `↳ ${redact(l)}\n`).join("");
  console.log(`\n${bar}\n${lines.map((l) => `██ ${l.padEnd(width - 6)} ██`).join("\n")}\n${bar}\n${below}`);
}

type Products = Record<string, { payoff: string; auction?: string; observationDates: (string | number)[] }>;

export function createDirector(file: string, products: () => { products: Products; initialLevel: string | number; sandbox?: { auction?: string } }) {
  const cues: Cue[] = [];
  const knocked = new Set<string>();
  let fixings = 0;

  const cue = (kind: string, label: string, page: string, extra: Partial<Cue> = {}) => {
    const now = new Date();
    const entry: Cue = { n: cues.length + 1, local: localTime(now), utc: now.toISOString(), kind, label: redact(label), page, ...extra };
    cues.push(entry);
    writeFileSync(file, `${JSON.stringify(cues, null, 2)}\n`);
    banner(`${entry.local.slice(11, 19)}  ${entry.label}`, page, page === PAGE.etherscan ? (extra.links ?? []) : []);
  };

  const txOf = (e: Record<string, any>) => (typeof e.hash === "string" ? e.hash : typeof e.tx === "string" ? e.tx.split("/").at(-1) : undefined);

  async function onFixing(e: Record<string, any>) {
    fixings += 1;
    const { products: list, initialLevel } = products();
    const ratioBps = (BigInt(e.level) * 10_000n) / BigInt(initialLevel);
    cue("fixing", `FIXING ${fixings}: ${(Number(ratioBps) / 100).toFixed(2)}% OF INITIAL`, PAGE.site, { tx: txOf(e) });
    const checks: [string, "knockOutBps" | "barrierBps", "knock-out" | "knock-in", (r: bigint, b: bigint) => boolean][] = [
      ["fin", "knockOutBps", "knock-out", (r, b) => r >= b],
      ["kirc", "barrierBps", "knock-in", (r, b) => r <= b],
    ];
    for (const [key, getter, kind, hit] of checks) {
      const p = list[key];
      if (!p || knocked.has(key) || !p.observationDates.map(Number).includes(Number(e.date))) continue;
      const barrier = (await publicClient.readContract({ address: getAddress(p.payoff), abi: barrierAbi, functionName: getter })) as bigint;
      if (!hit(ratioBps, barrier)) continue;
      knocked.add(key);
      cue(kind, `${kind.toUpperCase()}: ${NAMES[key]} (barrier ${(Number(barrier) / 100).toFixed(0)}%)`, PAGE.site, { product: key, tx: txOf(e) });
    }
  }

  function onLog(e: Record<string, any>) {
    const product = e.product as string | undefined;
    const name = product ? NAMES[product] ?? product : "";
    const ens = e.agent ? `${e.agent}.spear.eth` : "";
    if (e.step === "replace-stuck") return cue("replace-stuck", `STUCK TX REPLACED: ${String(e.agent ?? "").toUpperCase()}, ${String(e.reason).split(":")[0]}`, PAGE.terminal, { tx: txOf(e) });
    if (e.step === "deploy") return cue("deploy", "DEPLOYED: 3 NOTES, 3 AUCTIONS", PAGE.terminal);
    if (e.step === "ready") return cue("ready", "BIDS PREPARED, WAITING FOR THE OPENING", PAGE.auction);
    if (e.step === "late") return cue("late", "PREPARATION LATE, RUN STOPPED", PAGE.terminal);
    if (e.step === "plan" && e.plan?.action === "abstain" && !String(e.reason).startsWith("auction")) return cue("abstain", `ABSTAINED: ${ens} ON ${name}`, PAGE.site, { product, agent: e.agent });
    if (e.step === "bid") return cue(e.ok ? "bid-accepted" : "bid-refused", `${e.ok ? "BID ACCEPTED" : "BID REFUSED"}: ${ens} ON ${name}${e.ok ? "" : ` (${String(e.reason).replace(/^rejected: /, "")})`}`, PAGE.auction, { product, agent: e.agent, tx: txOf(e) });
    if (e.step === "exfiltrate") return cue("exfiltrate-blocked", `TRANSFER BLOCKED BY BLOXCHAIN: ${ens}`, PAGE.terminal, { agent: e.agent, tx: txOf(e) });
    if (e.step === "auction-closed") return cue("auction-closed", `CLOSED: ${name}, ${String(e.reason).split(",").slice(1, 2).join("").trim().toUpperCase()}`, PAGE.auction, { product });
    if (e.step === "pool" && e.ok) {
      const links = [e.initializeTx && `pool created: ${txUrl(e.initializeTx)}`, e.liquidityTx && `liquidity added: ${txUrl(e.liquidityTx)}`].filter(Boolean) as string[];
      return cue("pool", `UNISWAP V4 POOL: ${name}`, PAGE.etherscan, { product, tx: txOf(e), links });
    }
    if (e.step === "fixing") return onFixing(e).catch(() => undefined);
    if (e.step === "settle") return cue("settle", `SETTLED: ${name}, PAID ${(Number(e.paid) / 1e6).toFixed(2)} USDC/NOTE`, PAGE.site, { product, tx: txOf(e) });
    if (e.step === "redeem") return cue("redeem", `REDEEMED: ${ens} ON ${name}`, PAGE.terminal, { product, agent: e.agent, tx: txOf(e) });
    if (e.step === "done") return cue("done", "CYCLE COMPLETE", PAGE.site);
  }

  function watchOutsiders(known: Address[]) {
    const ignore = new Set(known.map((a) => getAddress(a)));
    let last = 0n;
    const seen = new Set<Hex>();
    const tick = async () => {
      const { products: list, sandbox } = products();
      const auctions = new Set([...Object.values(list).map((p) => p.auction), sandbox?.auction].filter(Boolean).map((a) => getAddress(a!)));
      const head = await publicClient.getBlockNumber();
      if (last === 0n) last = head - 1n;
      for (let n = last + 1n; n <= head; n++) {
        const block = await publicClient.getBlock({ blockNumber: n, includeTransactions: true });
        for (const tx of block.transactions) {
          if (!tx.to || !auctions.has(getAddress(tx.to)) || ignore.has(getAddress(tx.from)) || seen.has(tx.hash)) continue;
          seen.add(tx.hash);
          const receipt = await publicClient.getTransactionReceipt({ hash: tx.hash });
          if (receipt.status === "reverted") cue("wallet-refused", `WALLET REFUSED: ${getAddress(tx.from).slice(0, 8)}… REVERTED ONCHAIN`, PAGE.live, { tx: tx.hash });
        }
        last = n;
      }
    };
    let busy = false;
    const id = setInterval(() => {
      if (busy) return;
      busy = true;
      tick().catch(() => undefined).finally(() => (busy = false));
    }, 6_000);
    return () => clearInterval(id);
  }

  return { cue, onLog, watchOutsiders, cues };
}

export function countdown(label: string, page: string, seconds: number) {
  const line = `⏳ ${redact(label).toUpperCase()} IN ${formatDuration(seconds)} → ${page}`;
  if (process.stdout.isTTY) process.stdout.write(`\r\x1b[K${line}`);
  else console.log(line);
}

export { PAGE };
