import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { parseAbi } from "viem";
import { SEPOLIA, address, publicClient, rpcUrls, sendAs } from "./lib/env.js";
import { deploySandbox } from "./deploy-sandbox.js";

function serveFailingProxy(port: number, target: string, failAfterSends: number) {
  let sent = 0;
  createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString();
    sent += (body.match(/eth_sendRawTransaction/g) ?? []).length;
    if (sent > failAfterSends || failAfterSends < 0) {
      console.log("proxy: 429");
      res.writeHead(429, { "content-type": "application/json" });
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32005, message: "Rate limit exceeded" } }));
    }
    const upstream = await fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body });
    res.writeHead(upstream.status, { "content-type": "application/json" });
    res.end(await upstream.text());
  }).listen(port);
}

async function startProxy(port: number, target: string, failAfterSends: number) {
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1], "--proxy", String(port), target, String(failAfterSends)], { stdio: ["ignore", "pipe", "inherit"] });
  let refused = 0;
  child.stdout!.on("data", (d: Buffer) => (refused += (d.toString().match(/proxy: 429/g) ?? []).length));
  await new Promise((r) => setTimeout(r, 1_500));
  return { child, refused: () => refused };
}

async function main() {
  const [proxyUrl, target] = rpcUrls();
  const port = Number(new URL(proxyUrl).port);
  console.log(`primary ${proxyUrl} (failing proxy), fallback ${target}`);

  let proxy: { child: ChildProcess; refused: () => number } = await startProxy(port, target, -1);
  const block = await publicClient.getBlockNumber();
  const usdc = parseAbi(["function mint(address to, uint256 amount)"]);
  const { hash } = await sendAs("DEPLOYER", { address: SEPOLIA.mockUsdc, abi: usdc, functionName: "mint", args: [address("DEPLOYER"), 1_000_000n] });
  console.log(`viem: block ${block} read and tx ${hash.slice(0, 10)}… mined through the fallback; the primary refused ${proxy.refused()} request(s) with 429`);
  proxy.child.kill();

  proxy = await startProxy(port, target, 2);
  const { sandbox, attempts } = deploySandbox(2_500);
  const codes = await Promise.all(["oracle", "note", "hook", "auction"].map(async (k) => [k, ((await publicClient.getCode({ address: sandbox[k] })) ?? "0x").length > 2] as const));
  const bound = await publicClient.readContract({ address: sandbox.hook, abi: parseAbi(["function auction() view returns (address)"]), functionName: "auction" }).catch(() => undefined);
  console.log(`forge: ${attempts.join(" → ")}; the primary refused ${proxy.refused()} request(s) after 2 broadcast transactions`);
  console.log(`addresses recorded: ${codes.map(([k, ok]) => `${k} ${ok ? "has code" : "NO CODE"}`).join(", ")}; hook bound to the recorded auction: ${bound?.toLowerCase() === String(sandbox.auction).toLowerCase()}`);
  if (codes.some(([, ok]) => !ok)) throw new Error("recorded addresses do not match the deployment");
  proxy.child.kill();
}

if (process.argv[2] === "--proxy") {
  serveFailingProxy(Number(process.argv[3]), process.argv[4], Number(process.argv[5]));
} else {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
