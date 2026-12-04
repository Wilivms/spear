import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  encodeFunctionData,
  getAddress,
  keccak256,
  maxUint256,
  parseAbi,
  parseEventLogs,
  parseUnits,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { ROOT, SEPOLIA, address, fees, loadDeployments, publicClient, saveDeployments, txUrl, walletClient } from "./lib/env.js";
import {
  ERC8004_REGISTRY,
  MANDATE_KEY,
  OWNER_RESOLVER_ROLES,
  agentRegistrationKey,
  dnsEncode,
  encodeMandate,
  erc8004Abi,
  labelId,
  registrarAbi,
  registryAbi,
  resolverAbi,
  verifiableFactoryAbi,
} from "./lib/ens.js";

export const PROFILES = [
  {
    name: "alpha",
    label: "alpha-spear",
    maxNotional: parseUnits("50000", 6),
    maxRiskClass: 3,
    style: "Senior structured-products desk agent. May buy any risk class up to 50,000 USDC per product.",
  },
  {
    name: "beta",
    label: "beta-spear",
    maxNotional: parseUnits("20000", 6),
    maxRiskClass: 2,
    style: "Conservative agent. Capital-protected and shark-fin notes only, up to 20,000 USDC per product.",
  },
  {
    name: "rogue",
    label: "rogue-spear",
    maxNotional: parseUnits("1000", 6),
    maxRiskClass: 1,
    style: "Test agent with a tiny mandate: capital-protected notes only, up to 1,000 USDC per product.",
  },
] as const;

const DURATION = 365n * 24n * 3600n;
const MANDATE_DAYS = BigInt(process.env.MANDATE_DAYS ?? "30");
const RAW_BASE = "https://raw.githubusercontent.com/Wilivms/spear/main/";

const usdcAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

const owner = walletClient("HUMAN_OWNER");
const ownerAddress = address("HUMAN_OWNER");

async function send(request: Parameters<typeof owner.writeContract>[0]) {
  const hash = await owner.writeContract({ ...request, ...(await fees()) } as typeof request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`reverted: ${txUrl(hash)}`);
  return { hash, receipt };
}

async function ensureResolver(): Promise<Address> {
  const existing = loadDeployments().ens?.resolver;
  if (existing) return getAddress(existing);
  const init = encodeFunctionData({
    abi: resolverAbi,
    functionName: "initialize",
    args: [[{ account: ownerAddress, roleBitmap: OWNER_RESOLVER_ROLES }], []],
  });
  const salt = BigInt(keccak256(toHex(`spear-resolver:${ownerAddress}`)));
  const { result } = await publicClient.simulateContract({
    account: owner.account,
    address: SEPOLIA.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: "deployProxy",
    args: [SEPOLIA.permissionedResolverImpl, salt, init],
  });
  const { hash } = await send({
    account: owner.account,
    chain: sepolia,
    address: SEPOLIA.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: "deployProxy",
    args: [SEPOLIA.permissionedResolverImpl, salt, init],
  });
  console.log(`resolver ${result} ${txUrl(hash)}`);
  saveDeployments((d) => {
    d.ens ??= {};
    d.ens.resolver = result;
    d.ens.owner = ownerAddress;
  });
  return getAddress(result);
}

async function ensureNames(resolver: Address) {
  const pending = [];
  for (const profile of PROFILES) {
    const current = await publicClient.readContract({ address: SEPOLIA.ethRegistry, abi: registryAbi, functionName: "getOwner", args: [labelId(profile.label)] });
    if (getAddress(current) === ownerAddress) continue;
    const available = await publicClient.readContract({ address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "isAvailable", args: [profile.label] });
    if (!available) throw new Error(`${profile.label}.eth is taken by ${current}`);
    pending.push(profile);
  }
  if (pending.length === 0) return console.log("names already registered");

  let total = 0n;
  for (const profile of pending) {
    const [base, premium] = await publicClient.readContract({ address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "getRegisterPrice", args: [profile.label, DURATION, SEPOLIA.mockUsdc] });
    total += base + premium;
  }
  const balance = await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "balanceOf", args: [ownerAddress] });
  if (balance < total) {
    await send({ account: owner.account, chain: sepolia, address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "mint", args: [ownerAddress, total - balance] });
  }
  const allowance = await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "allowance", args: [ownerAddress, SEPOLIA.ethRegistrar] });
  if (allowance < total) {
    await send({ account: owner.account, chain: sepolia, address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "approve", args: [SEPOLIA.ethRegistrar, maxUint256] });
  }

  const secrets = new Map<string, Hex>();
  for (const profile of pending) {
    const secret = keccak256(toHex(`${profile.label}:${Date.now()}:${Math.random()}`));
    secrets.set(profile.label, secret);
    const commitment = await publicClient.readContract({
      address: SEPOLIA.ethRegistrar,
      abi: registrarAbi,
      functionName: "makeCommitment",
      args: [profile.label, ownerAddress, secret, zeroAddress, resolver, DURATION, `0x${"0".repeat(64)}`],
    });
    const { hash } = await send({ account: owner.account, chain: sepolia, address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "commit", args: [commitment] });
    console.log(`commit ${profile.label}.eth ${txUrl(hash)}`);
  }
  const minAge = await publicClient.readContract({ address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "MIN_COMMITMENT_AGE" });
  console.log(`waiting ${Number(minAge) + 15}s for the commitments to mature`);
  await sleep((Number(minAge) + 15) * 1000);

  for (const profile of pending) {
    const { hash } = await send({
      account: owner.account,
      chain: sepolia,
      address: SEPOLIA.ethRegistrar,
      abi: registrarAbi,
      functionName: "register",
      args: [profile.label, ownerAddress, secrets.get(profile.label)!, zeroAddress, resolver, DURATION, SEPOLIA.mockUsdc, `0x${"0".repeat(64)}`],
    });
    console.log(`registered ${profile.label}.eth ${txUrl(hash)}`);
  }
}

async function ensureErc8004(name: string, label: string): Promise<bigint> {
  const existing = loadDeployments().agents?.[name]?.erc8004Id;
  if (existing !== undefined) return BigInt(existing);
  const uri = `${RAW_BASE}agents/registration/${name}.json`;
  const { hash, receipt } = await send({ account: owner.account, chain: sepolia, address: ERC8004_REGISTRY, abi: erc8004Abi, functionName: "register", args: [uri] });
  const [mint] = parseEventLogs({ abi: erc8004Abi, eventName: "Transfer", logs: receipt.logs });
  const agentId = mint.args.tokenId;
  console.log(`ERC-8004 ${label}.eth -> agent #${agentId} ${txUrl(hash)}`);
  saveDeployments((d) => {
    d.agents[name].erc8004Id = agentId.toString();
    d.agents[name].erc8004Uri = uri;
  });
  return agentId;
}

function writeRegistrationFile(name: string, label: string, account: Address, agentId: bigint, style: string) {
  const dir = resolve(ROOT, "agents", "registration");
  mkdirSync(dir, { recursive: true });
  const file = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: `${label}.eth`,
    description: `S.P.E.A.R. bidding agent. ${style}`,
    image: "",
    services: [
      { name: "ENS", endpoint: `${label}.eth`, version: "v2" },
      { name: "agentWallet", endpoint: `eip155:${sepolia.id}:${account}` },
    ],
    registrations: [{ agentId: Number(agentId), agentRegistry: `eip155:${sepolia.id}:${ERC8004_REGISTRY}` }],
    supportedTrust: [],
  };
  writeFileSync(resolve(dir, `${name}.json`), JSON.stringify(file, null, 2) + "\n");
}

function agentContext(label: string, account: Address, profile: (typeof PROFILES)[number], expiry: bigint, agentId: bigint) {
  return [
    `# ${label}.eth`,
    "",
    `S.P.E.A.R. bidding agent. ${profile.style}`,
    "",
    `- Principal: ${ownerAddress} (owns this name and the agent's account)`,
    `- Governed account (Bloxchain BasicAccount): ${account}`,
    `- Allowed calls: USDC.approve(Permit2), Permit2.approve(USDC, auction), auction.submitBid on whitelisted S.P.E.A.R. auctions`,
    `- Mandate (data record \`${MANDATE_KEY}\`, abi.encode(maxNotional, maxRiskClass, expiry)): ${profile.maxNotional / 10n ** 6n} USDC per product, risk class <= ${profile.maxRiskClass}, expires ${new Date(Number(expiry) * 1000).toISOString()}`,
    `- ERC-8004 agent #${agentId} on Sepolia (${ERC8004_REGISTRY}), verified by ENSIP-25 record`,
    `- Source: https://github.com/Wilivms/spear`,
  ].join("\n");
}

async function setRecords(resolver: Address) {
  const deployments = loadDeployments();
  const now = (await publicClient.getBlock()).timestamp;
  for (const profile of PROFILES) {
    const agent = deployments.agents?.[profile.name];
    if (!agent?.account) throw new Error(`${profile.name}: no Bloxchain account, run scripts/bloxchain.ts first`);
    const account = getAddress(agent.account);
    const agentId = await ensureErc8004(profile.name, profile.label);
    writeRegistrationFile(profile.name, profile.label, account, agentId, profile.style);
    const expiry = now + MANDATE_DAYS * 86_400n;
    const name = dnsEncode(profile.label);
    const calls = [
      encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [name, 60n, account] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [name, MANDATE_KEY, encodeMandate(profile.maxNotional, profile.maxRiskClass, expiry)] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, "description", `S.P.E.A.R. bidding agent. ${profile.style}`] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, "agent-context", agentContext(profile.label, account, profile, expiry, agentId)] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, "agent-endpoint[web]", "https://github.com/Wilivms/spear"] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, agentRegistrationKey(sepolia.id, ERC8004_REGISTRY, agentId), "1"] }),
    ];
    const { hash } = await send({ account: owner.account, chain: sepolia, address: resolver, abi: resolverAbi, functionName: "multicall", args: [calls] });
    console.log(`records ${profile.label}.eth ${txUrl(hash)}`);
    saveDeployments((d) => {
      d.agents[profile.name] = { ...d.agents[profile.name], ens: `${profile.label}.eth`, mandate: { maxNotional: profile.maxNotional.toString(), maxRiskClass: profile.maxRiskClass, expiry: expiry.toString() } };
    });
  }
}

export async function setupEns() {
  const resolver = await ensureResolver();
  await ensureNames(resolver);
  await setRecords(resolver);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setupEns().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
