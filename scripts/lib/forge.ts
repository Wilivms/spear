import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { ROOT, redact, rpcLabel, rpcUrls } from "./env.js";

const RPC_FAILURE = /429|too many requests|rate limit|timed? ?out|timeout|error sending request|connection (refused|reset|closed)|ECONNRESET|ECONNREFUSED|EOF while parsing|block not found|header not found|missing trie node|unknown block|50[234]|bad gateway|service unavailable/i;

export const isRpcFailure = (output: string) => RPC_FAILURE.test(output);

function pointResumeAt(cache: string, url: string) {
  if (!existsSync(cache)) return;
  const swap = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(swap) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "rpc" ? url : swap(v)])) : value;
  writeFileSync(cache, JSON.stringify(swap(JSON.parse(readFileSync(cache, "utf8"))), null, 2));
}

export type ForgeRun = { result: SpawnSyncReturns<string>; output: string; url: string; attempts: string[] };

export function forgeScript(script: string, env: Record<string, string>, outputs: string[] = [], chainId = 11155111): ForgeRun {
  const urls = rpcUrls();
  const broadcast = resolve(ROOT, "contracts", "broadcast", basename(script), String(chainId), "run-latest.json");
  const cache = resolve(ROOT, "contracts", "cache", basename(script), String(chainId), "run-latest.json");
  const attempts: string[] = [];
  let resume = false;
  let last: ForgeRun | undefined;
  let firstBroadcast: { stdout: string; files: Map<string, string> } | undefined;
  for (const [i, url] of urls.entries()) {
    const started = Date.now();
    const args = ["script", script, "--rpc-url", url, "--broadcast", "--slow", "--no-storage-caching", "--gas-estimate-multiplier", process.env.SPEAR_GAS_MULTIPLIER ?? "1000"];
    if (resume) {
      args.push("--resume");
      pointResumeAt(cache, url);
    }
    const result = spawnSync("forge", args, { cwd: resolve(ROOT, "contracts"), stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: { ...process.env, ...env } });
    const output = redact(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
    attempts.push(`${rpcLabel(url)}${resume ? " (resume)" : ""}: ${result.status === 0 ? "ok" : "failed"}`);
    if (firstBroadcast) {
      for (const [file, content] of firstBroadcast.files) writeFileSync(file, content);
      result.stdout = firstBroadcast.stdout;
    }
    last = { result, output, url, attempts };
    if (result.status === 0 || !isRpcFailure(output) || i === urls.length - 1) return last;
    const broadcastStarted = existsSync(broadcast) && statSync(broadcast).mtimeMs >= started;
    if (broadcastStarted && !firstBroadcast) {
      firstBroadcast = { stdout: result.stdout ?? "", files: new Map(outputs.filter((f) => existsSync(f)).map((f) => [f, readFileSync(f, "utf8")])) };
    }
    resume = resume || broadcastStarted;
    console.log(`forge ${basename(script)}: ${rpcLabel(url)} failed (${output.match(RPC_FAILURE)?.[0]}), retrying on ${rpcLabel(urls[i + 1])}${resume ? " with --resume" : ""}`);
  }
  return last!;
}
