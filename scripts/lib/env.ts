import { config } from "dotenv";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, fallback, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
config({ path: resolve(ROOT, ".env"), quiet: true });

export const ROLES = [
  "DEPLOYER",
  "HUMAN_OWNER",
  "BROADCASTER",
  "FIXING_AGENT",
  "AGENT_ALPHA",
  "AGENT_BETA",
  "AGENT_ROGUE",
] as const;
export type Role = (typeof ROLES)[number];

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} in .env`);
  return value;
}

export function account(role: Role) {
  return privateKeyToAccount(required(`${role}_PRIVATE_KEY`) as Hex);
}

export function address(role: Role): Address {
  return required(`${role}_ADDRESS`) as Address;
}

const PUBLIC_FALLBACKS = ["https://sepolia.gateway.tenderly.co", "https://ethereum-sepolia-rpc.publicnode.com"];

export function rpcUrls(): string[] {
  if (process.env.SPEAR_RPC_URLS) return process.env.SPEAR_RPC_URLS.split(",").map((u) => u.trim()).filter(Boolean);
  if (process.env.SPEAR_RPC_URL) return [process.env.SPEAR_RPC_URL];
  return [...new Set([process.env.SEPOLIA_RPC_URL_PRIMARY, ...PUBLIC_FALLBACKS, process.env.SEPOLIA_RPC_URL].filter((u): u is string => Boolean(u)))];
}

export const rpcUrl = () => rpcUrls()[0];

export const rpcLabel = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "rpc";
  }
};

const secretRpcs = () =>
  [process.env.SEPOLIA_RPC_URL_PRIMARY, process.env.SEPOLIA_RPC_URL, ...rpcUrls()].filter((u): u is string => Boolean(u) && /^https?:\/\/[^/]+\/.+/.test(u!));

export function redact(text: string): string {
  let out = text;
  for (const url of secretRpcs()) {
    const parsed = new URL(url);
    const hidden = `${parsed.protocol}//${parsed.host}/<hidden>`;
    out = out.split(url).join(hidden).split(url.replace(/\/$/, "")).join(hidden);
    for (const part of parsed.pathname.split("/").filter((p) => p.length >= 16)) out = out.split(part).join("<hidden>");
  }
  return out;
}

const transport = () =>
  fallback(
    rpcUrls().map((url) => http(url, { retryCount: 1, retryDelay: 1_000, timeout: 10_000 })),
    { rank: false, retryCount: 2 },
  );

export const publicClient = createPublicClient({ chain: sepolia, transport: transport() });

export function walletClient(role: Role) {
  return createWalletClient({ account: account(role), chain: sepolia, transport: transport() });
}

export const DEPLOYMENTS_PATH = resolve(ROOT, "deployments", process.env.SPEAR_DEPLOYMENTS ?? "sepolia.json");
export const IS_MARKET = basename(DEPLOYMENTS_PATH).endsWith("-market.json");
export const MAIN_DEPLOYMENTS_PATH = IS_MARKET ? DEPLOYMENTS_PATH.replace(/-market\.json$/, ".json") : DEPLOYMENTS_PATH;
export const MARKET_DEPLOYMENTS_PATH = MAIN_DEPLOYMENTS_PATH.replace(/\.json$/, "-market.json");
export const NETWORK = basename(MAIN_DEPLOYMENTS_PATH) === "sepolia.json" ? "sepolia" : "fork";

export function loadDeployments(): Record<string, any> {
  return existsSync(DEPLOYMENTS_PATH) ? JSON.parse(readFileSync(DEPLOYMENTS_PATH, "utf8")) : {};
}

export function saveDeployments(update: (current: Record<string, any>) => void) {
  const current = loadDeployments();
  update(current);
  mkdirSync(dirname(DEPLOYMENTS_PATH), { recursive: true });
  writeFileSync(DEPLOYMENTS_PATH, JSON.stringify(current, null, 2) + "\n");
}

export const SEPOLIA = {
  mockUsdc: "0x240b0316df57887dbbe58b586508b19e633a14aa",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  ccaFactory: "0x000000001F26a0044BaA66024e7b6599c61963F8",
  lbpStrategyFactory: "0xdC3553B7Cea1ad3DAB35cBE9d40728C4198BCBb6",
  ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
  ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  universalResolver: "0x24e1d8e068620b647ca097f961a61055f4f42d72",
  permissionedResolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
  userRegistryImpl: "0x9bd8a88719068d09ecee662f36c0e3856708366a",
  bloxFactory: "0xd0b7fb73518a6f02a06213c909ecb9f410c48da8",
  bloxTemplate: "0xcd82b509a099b69e612ebc8c20bbe9f900b17402",
  verifiableFactory: "0xda70306c98e97ece36f997a21368e53298572991",
} as const satisfies Record<string, Address>;

export const txUrl = (hash: Hex) => `https://sepolia.etherscan.io/tx/${hash}`;

export function artifactAbi(contract: string): any[] {
  const path = resolve(ROOT, "contracts", "out", `${contract}.sol`, `${contract}.json`);
  return JSON.parse(readFileSync(path, "utf8")).abi;
}

export const PRIORITY_FEE = 2_000n;
export const MIN_MAX_FEE = 10_000_000n;

export const maxFeeFor = (base: bigint) => (base * 20n > MIN_MAX_FEE ? base * 20n : MIN_MAX_FEE) + PRIORITY_FEE;

export async function fees() {
  const block = await publicClient.getBlock();
  return { maxFeePerGas: maxFeeFor(block.baseFeePerGas ?? 1_000n), maxPriorityFeePerGas: PRIORITY_FEE };
}

export async function pendingNonces(target: Address) {
  const [latest, pending] = await Promise.all([
    publicClient.getTransactionCount({ address: target, blockTag: "latest" }),
    publicClient.getTransactionCount({ address: target, blockTag: "pending" }),
  ]);
  return { latest, pending };
}

export async function replaceStuck(role: Role, log: (e: Record<string, unknown>) => void) {
  const self = address(role);
  const { latest, pending } = await pendingNonces(self);
  for (let nonce = latest; nonce < pending; nonce++) {
    const client = walletClient(role);
    const hash = await client.sendTransaction({ to: self, value: 0n, nonce, gas: 21_000n, ...(await fees()) } as any);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    log({ agent: role.toLowerCase(), step: "replace-stuck", ok: receipt.status === "success", reason: `nonce ${nonce} was pending: replaced by a 0 ETH transfer to itself at the current fee`, tx: txUrl(hash) });
  }
}

export async function waitForCode(target: Address, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const code = await publicClient.getCode({ address: target });
    if (code && code !== "0x") return;
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`no code at ${target} after ${timeoutMs / 1000}s`);
}

async function simulateWithRetry(request: any, attempts = 4): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await publicClient.simulateContract(request)).request;
    } catch (error) {
      if (attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
}

export async function sendAs(role: Role, request: Record<string, unknown>) {
  const client = walletClient(role);
  const simulated = await simulateWithRetry({ ...(request as any), account: client.account });
  const hash = await client.writeContract({ ...(simulated as any), ...(await fees()) });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`reverted: ${txUrl(hash)}`);
  return { hash, receipt };
}
