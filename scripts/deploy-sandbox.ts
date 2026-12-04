import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { DEPLOYMENTS_PATH, ROOT, publicClient, saveDeployments } from "./lib/env.js";
import { forgeScript } from "./lib/forge.js";

const BLOCK_SECONDS = 12;

export function deploySandbox(blocks = 62_500) {
  const out = resolve(ROOT, "deployments", `sandbox-${Date.now()}.tmp.json`);
  const { result, output, attempts } = forgeScript("script/DeploySandbox.s.sol", { SANDBOX_BLOCKS: String(blocks), DEPLOYMENTS_FILE: out }, [out]);
  if (result.status !== 0 || !existsSync(out)) {
    const tail = output.split("\n").filter((l) => /Error|error|revert|fail/i.test(l)).slice(-8).join("\n");
    throw new Error(`forge sandbox deploy failed:\n${tail}`);
  }
  const sandbox = JSON.parse(readFileSync(out, "utf8"));
  rmSync(out);
  saveDeployments((d) => {
    if (d.sandbox) {
      d.history ??= [];
      d.history.push({ sandbox: d.sandbox });
    }
    d.sandbox = { name: "Sandbox Capital-Protected Note", ...sandbox };
  });
  return { sandbox, attempts };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { sandbox } = deploySandbox(Number(process.argv.find((a) => a.startsWith("--blocks="))?.split("=")[1] ?? 62_500));
  const block = await publicClient.getBlockNumber();
  const closes = new Date(Date.now() + Number(BigInt(sandbox.auctionEndBlock) - block) * BLOCK_SECONDS * 1000);
  console.log(`sandbox auction ${sandbox.auction} in ${DEPLOYMENTS_PATH}, blocks ${sandbox.auctionStartBlock}-${sandbox.auctionEndBlock}, closes around ${closes.toISOString()}`);
}
