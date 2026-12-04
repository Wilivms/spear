import { spawnSync } from "node:child_process";
import { DEPLOYMENTS_PATH, ROOT, redact } from "./env.js";

const FEED = "web/public/data/feed.json";

const run = (cmd: string, args: string[]) => {
  const result = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8" });
  return { ok: result.status === 0, out: redact(`${result.stdout ?? ""}${result.stderr ?? ""}`.trim()) };
};

export function publishFeed(label: string, log: (e: Record<string, unknown>) => void, push = DEPLOYMENTS_PATH.endsWith("sepolia.json")) {
  const exported = run("npx", ["tsx", "scripts/export-web.ts"]);
  if (!exported.ok) return log({ step: "publish", ok: false, reason: `export failed: ${exported.out.split("\n").at(-1)}` });
  if (!push) return log({ step: "publish", ok: true, reason: `feed exported (${label}), not pushed: not a Sepolia run` });
  if (run("git", ["diff", "--quiet", "--", FEED]).ok) return log({ step: "publish", ok: true, reason: `feed unchanged (${label})` });
  const committed = run("git", ["commit", "-m", `feed: ${label}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, "--", FEED]);
  if (!committed.ok) return log({ step: "publish", ok: false, reason: `commit failed: ${committed.out.split("\n").at(-1)}` });
  const pushed = run("git", ["push", "-q"]);
  log({ step: "publish", ok: pushed.ok, reason: pushed.ok ? `feed pushed (${label}), Vercel redeploys in about a minute` : `push failed: ${pushed.out.split("\n").at(-1)}` });
}
