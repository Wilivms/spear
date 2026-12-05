import { appendFileSync } from "node:fs";
import { ROLES, address, pendingNonces, publicClient, redact, type Role } from "./lib/env.js";
import { banner } from "./lib/director.js";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const logFile = arg("log");
const afterSeconds = Number(arg("after") ?? 180);
const pollMs = Number(arg("poll") ?? 15_000);
const directing = process.argv.includes("--director");
const roles = (arg("roles")?.split(",") ?? ["DEPLOYER", "BROADCASTER", "FIXING_AGENT", "HUMAN_OWNER"]).filter((r): r is Role => (ROLES as readonly string[]).includes(r));

type Watch = { nonce: number; since: number; alerted: number };
const watches = new Map<Role, Watch>();

function alert(role: Role, nonce: number, minutes: number, base: bigint | null | undefined) {
  const reason = `a transaction from ${role} (nonce ${nonce}) has been pending for ${minutes.toFixed(1)} min without being mined; base fee ${base ?? "?"} wei`;
  if (logFile) appendFileSync(logFile, `${JSON.stringify({ ts: new Date().toISOString(), agent: role.toLowerCase(), step: "stuck-tx", ok: false, reason, nonce })}\n`);
  if (directing) banner(`stuck tx: ${role} nonce ${nonce}, ${Math.floor(minutes)} min`, "terminal (check the base fee, the run is waiting)");
  else console.log(`[watch] stuck-tx: ${reason}`);
}

async function tick() {
  const now = Date.now();
  const block = await publicClient.getBlock().catch(() => undefined);
  for (const role of roles) {
    const nonces = await pendingNonces(address(role)).catch(() => undefined);
    if (!nonces) continue;
    if (nonces.pending <= nonces.latest) {
      watches.delete(role);
      continue;
    }
    const current = watches.get(role);
    if (!current || current.nonce !== nonces.latest) {
      watches.set(role, { nonce: nonces.latest, since: now, alerted: 0 });
      continue;
    }
    const waited = (now - current.since) / 1000;
    if (waited >= afterSeconds && now - current.alerted >= afterSeconds * 1000) {
      current.alerted = now;
      alert(role, current.nonce, waited / 60, block?.baseFeePerGas);
    }
  }
}

process.on("disconnect", () => process.exit(0));
let busy = false;
setInterval(() => {
  if (busy) return;
  busy = true;
  tick()
    .catch((error) => console.error(redact(`[watch] ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`)))
    .finally(() => (busy = false));
}, pollMs);
tick().catch(() => undefined);
