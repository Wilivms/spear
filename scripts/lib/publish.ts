import { spawnSync } from "node:child_process";
import { basename } from "node:path";
import { MAIN_DEPLOYMENTS_PATH, NETWORK, ROOT, redact } from "./env.js";

const FEED = "web/public/data/feed.json";
const TIMEOUT_MS = 60_000;
export const FROZEN_AT = Date.parse("2026-12-06T17:00:00Z");
const frozen = (label: string, log: Log) => log({ step: "publish", ok: true, reason: `repo frozen since the ETHGlobal deadline (Dec 6, 18:00 Paris): nothing exported, committed or pushed (${label})` });

type Log = (e: Record<string, unknown>) => void;

const run = (cwd: string, cmd: string, args: string[], extra: Record<string, string> = {}) => {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: TIMEOUT_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...extra } });
  const out = redact(`${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? ` ${result.error.message}` : ""}`.trim());
  return { ok: result.status === 0, out, last: out.split("\n").at(-1) ?? "" };
};

export function commitAndPush(label: string, log: Log, cwd = ROOT, file = FEED, now = Date.now()) {
  if (now >= FROZEN_AT) return frozen(label, log);
  try {
    if (!run(cwd, "git", ["diff", "--quiet", "--", file]).ok) {
      const committed = run(cwd, "git", ["commit", "-m", `feed: ${label}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, "--", file]);
      if (!committed.ok) return log({ step: "publish", ok: false, reason: `commit failed (${label}), will retry at the next publish: ${committed.last}` });
    }
    const ahead = run(cwd, "git", ["rev-list", "--count", "@{u}..HEAD"]);
    if (ahead.ok && Number(ahead.out) === 0) return log({ step: "publish", ok: true, reason: `feed already on GitHub (${label})` });
    const pushed = run(cwd, "git", ["push", "-q"]);
    log({ step: "publish", ok: pushed.ok, reason: pushed.ok ? `feed pushed (${label}), Vercel redeploys in about a minute` : `push failed (${label}), the run goes on and the next publish retries: ${pushed.last}` });
  } catch (error) {
    log({ step: "publish", ok: false, reason: `publish failed (${label}), the run goes on: ${redact(error instanceof Error ? error.message : String(error))}` });
  }
}

export function publishFeed(label: string, log: Log, push = NETWORK === "sepolia", now = Date.now()) {
  if (now >= FROZEN_AT) return frozen(label, log);
  try {
    const exported = run(ROOT, "npx", ["tsx", "scripts/export-web.ts"], { SPEAR_DEPLOYMENTS: basename(MAIN_DEPLOYMENTS_PATH) });
    if (!exported.ok) return log({ step: "publish", ok: false, reason: `export failed (${label}), the run goes on: ${exported.last}` });
    if (!push) return log({ step: "publish", ok: true, reason: `feed exported (${label}), not pushed: not a Sepolia run` });
    commitAndPush(label, log, ROOT, FEED, now);
  } catch (error) {
    log({ step: "publish", ok: false, reason: `publish failed (${label}), the run goes on: ${redact(error instanceof Error ? error.message : String(error))}` });
  }
}
