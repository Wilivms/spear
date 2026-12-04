import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { redact, rpcLabel, rpcUrls } from "./lib/env.js";

async function main() {
  for (const url of rpcUrls()) {
    try {
      const block = await createPublicClient({ chain: sepolia, transport: http(url, { timeout: 10_000, retryCount: 0 }) }).getBlockNumber();
      console.log(`${rpcLabel(url)}: block ${block}`);
    } catch (error) {
      console.log(redact(`${rpcLabel(url)}: failed (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`));
    }
  }
  if (!process.env.SEPOLIA_RPC_URL_PRIMARY) console.log("SEPOLIA_RPC_URL_PRIMARY is not set in .env");
}

main();
