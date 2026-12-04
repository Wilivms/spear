import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  encodeAbiParameters,
  encodeFunctionData,
  parseAbiParameters,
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
import { ROOT, SEPOLIA, account, address, type Role, fees, loadDeployments, publicClient, saveDeployments, txUrl, walletClient } from "./lib/env.js";
import {
  ACCOUNTS_DOMAIN,
  CONSENT_TYPES,
  PAYMENT_PREFERENCE_KEY,
  paymentPreference,
  ERC8004_REGISTRY,
  FLEET_LABEL,
  accountProofKey,
  accountsKey,
  consentMessage,
  encodeAccountProof,
  encodeAccounts,
  FLEET_ROOT_ROLES,
  MANDATE_KEY,
  OWNER_RESOLVER_ROLES,
  ROLE_SET_TEXT,
  STATUS_KEY,
  SUBNAME_ROLES,
  keyResource,
  agentName,
  fleetName,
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
    label: "alpha",
    maxNotional: parseUnits("50000", 6),
    maxRiskClass: 3,
    style: "Senior structured-products desk agent. May buy any risk class up to 50,000 USDC per product.",
  },
  {
    name: "beta",
    label: "beta",
    maxNotional: parseUnits("20000", 6),
    maxRiskClass: 2,
    style: "Conservative agent. Capital-protected and shark-fin notes only, up to 20,000 USDC per product.",
  },
  {
    name: "rogue",
    label: "rogue",
    maxNotional: parseUnits("1000", 6),
    maxRiskClass: 1,
    style: "Test agent with a tiny mandate: capital-protected notes only, up to 1,000 USDC per product.",
  },
] as const;

const DURATION = 365n * 24n * 3600n;
const MANDATE_DAYS = BigInt(process.env.MANDATE_DAYS ?? "30");
const PROOF_DAYS = 365n;
const AGENT_ROLES: Record<string, Role> = { alpha: "AGENT_ALPHA", beta: "AGENT_BETA", rogue: "AGENT_ROGUE" };
const signerOf = (name: string) => account(AGENT_ROLES[name]);
const RAW_BASE = "https://raw.githubusercontent.com/Wilivms/spear/main/";
const SITE = process.env.SPEAR_SITE ?? "https://spear-blush.vercel.app";
const cardUrl = (label: string) => `${SITE}/agents/${label}.json`;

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

async function deployProxy(implementation: Address, salt: bigint, init: Hex) {
  const request = {
    account: owner.account,
    address: SEPOLIA.verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: "deployProxy",
    args: [implementation, salt, init],
  } as const;
  const { result } = await publicClient.simulateContract(request);
  const { hash } = await send({ ...request, chain: sepolia });
  return { proxy: getAddress(result), hash };
}

async function ensureFleetRegistry(): Promise<Address> {
  const live = await publicClient.readContract({ address: SEPOLIA.ethRegistry, abi: registryAbi, functionName: "getSubregistry", args: [FLEET_LABEL] });
  if (live !== zeroAddress) return getAddress(live);
  const existing = loadDeployments().ens?.fleetRegistry;
  if (existing) return getAddress(existing);
  const init = encodeFunctionData({ abi: registryAbi, functionName: "initialize", args: [[{ account: ownerAddress, roleBitmap: FLEET_ROOT_ROLES }]] });
  const salt = BigInt(keccak256(toHex(`spear-fleet:${ownerAddress}:${FLEET_LABEL}`)));
  const { proxy, hash } = await deployProxy(SEPOLIA.userRegistryImpl, salt, init);
  console.log(`fleet registry ${proxy} ${txUrl(hash)}`);
  saveDeployments((d) => {
    d.ens = { ...d.ens, owner: ownerAddress, fleet: fleetName(), fleetRegistry: proxy };
  });
  return proxy;
}

async function ensureAgentResolver(name: string): Promise<Address> {
  const existing = loadDeployments().agents?.[name]?.resolver;
  if (existing) return getAddress(existing);
  const init = encodeFunctionData({
    abi: resolverAbi,
    functionName: "initialize",
    args: [[{ account: ownerAddress, roleBitmap: OWNER_RESOLVER_ROLES }], []],
  });
  const salt = BigInt(keccak256(toHex(`spear-resolver:${ownerAddress}:${agentName(name)}`)));
  const { proxy, hash } = await deployProxy(SEPOLIA.permissionedResolverImpl, salt, init);
  console.log(`resolver ${agentName(name)} ${proxy} ${txUrl(hash)}`);
  saveDeployments((d) => {
    d.agents[name] = { ...d.agents[name], resolver: proxy };
  });
  return proxy;
}

async function ensureParentName(fleetRegistry: Address) {
  const current = await publicClient.readContract({ address: SEPOLIA.ethRegistry, abi: registryAbi, functionName: "getOwner", args: [labelId(FLEET_LABEL)] });
  if (getAddress(current) === ownerAddress) {
    const sub = await publicClient.readContract({ address: SEPOLIA.ethRegistry, abi: registryAbi, functionName: "getSubregistry", args: [FLEET_LABEL] });
    if (getAddress(sub) !== fleetRegistry) throw new Error(`${fleetName()} points to subregistry ${sub}, expected ${fleetRegistry}`);
    return console.log(`${fleetName()} already registered`);
  }
  const available = await publicClient.readContract({ address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "isAvailable", args: [FLEET_LABEL] });
  if (!available) throw new Error(`${fleetName()} is taken by ${current}`);

  const [base, premium] = await publicClient.readContract({ address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "getRegisterPrice", args: [FLEET_LABEL, DURATION, SEPOLIA.mockUsdc] });
  const total = base + premium;
  const balance = await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "balanceOf", args: [ownerAddress] });
  if (balance < total) {
    await send({ account: owner.account, chain: sepolia, address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "mint", args: [ownerAddress, total - balance] });
  }
  const allowance = await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "allowance", args: [ownerAddress, SEPOLIA.ethRegistrar] });
  if (allowance < total) {
    await send({ account: owner.account, chain: sepolia, address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "approve", args: [SEPOLIA.ethRegistrar, maxUint256] });
  }

  const secret = keccak256(toHex(`${FLEET_LABEL}:${Date.now()}:${Math.random()}`));
  const referrer = `0x${"0".repeat(64)}` as Hex;
  const commitment = await publicClient.readContract({
    address: SEPOLIA.ethRegistrar,
    abi: registrarAbi,
    functionName: "makeCommitment",
    args: [FLEET_LABEL, ownerAddress, secret, fleetRegistry, zeroAddress, DURATION, referrer],
  });
  const committed = await send({ account: owner.account, chain: sepolia, address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "commit", args: [commitment] });
  console.log(`commit ${fleetName()} ${txUrl(committed.hash)}`);
  const minAge = await publicClient.readContract({ address: SEPOLIA.ethRegistrar, abi: registrarAbi, functionName: "MIN_COMMITMENT_AGE" });
  console.log(`waiting ${Number(minAge) + 15}s for the commitment to mature`);
  await sleep((Number(minAge) + 15) * 1000);
  const { hash } = await send({
    account: owner.account,
    chain: sepolia,
    address: SEPOLIA.ethRegistrar,
    abi: registrarAbi,
    functionName: "register",
    args: [FLEET_LABEL, ownerAddress, secret, fleetRegistry, zeroAddress, DURATION, SEPOLIA.mockUsdc, referrer],
  });
  console.log(`registered ${fleetName()} with subregistry ${fleetRegistry} ${txUrl(hash)}`);
}

async function ensureCanonicalParent(fleetRegistry: Address) {
  const [parent, label] = await publicClient.readContract({ address: fleetRegistry, abi: registryAbi, functionName: "getParent" });
  if (getAddress(parent) === getAddress(SEPOLIA.ethRegistry) && label === FLEET_LABEL) return;
  const { hash } = await send({ account: owner.account, chain: sepolia, address: fleetRegistry, abi: registryAbi, functionName: "setParent", args: [SEPOLIA.ethRegistry, FLEET_LABEL] });
  console.log(`fleet registry parent set to ${fleetName()} ${txUrl(hash)}`);
}

async function ensureSubname(fleetRegistry: Address, label: string, resolver: Address) {
  const [current, currentResolver] = await Promise.all([
    publicClient.readContract({ address: fleetRegistry, abi: registryAbi, functionName: "getOwner", args: [labelId(label)] }),
    publicClient.readContract({ address: fleetRegistry, abi: registryAbi, functionName: "getResolver", args: [label] }),
  ]);
  if (getAddress(current) === ownerAddress) {
    if (getAddress(currentResolver) !== resolver) {
      const { hash } = await send({ account: owner.account, chain: sepolia, address: fleetRegistry, abi: registryAbi, functionName: "setResolver", args: [labelId(label), resolver] });
      console.log(`resolver of ${agentName(label)} updated ${txUrl(hash)}`);
    }
    return;
  }
  const parentExpiry = await publicClient.readContract({ address: SEPOLIA.ethRegistry, abi: registryAbi, functionName: "getExpiry", args: [labelId(FLEET_LABEL)] });
  const { hash } = await send({
    account: owner.account,
    chain: sepolia,
    address: fleetRegistry,
    abi: registryAbi,
    functionName: "register",
    args: [label, ownerAddress, zeroAddress, resolver, SUBNAME_ROLES, parentExpiry],
  });
  console.log(`registered ${agentName(label)} in the ${fleetName()} subregistry ${txUrl(hash)}`);
}

async function ensureErc8004(name: string, label: string): Promise<bigint> {
  const existing = loadDeployments().agents?.[name]?.erc8004Id;
  if (existing !== undefined) return BigInt(existing);
  const uri = `${RAW_BASE}agents/registration/${name}.json`;
  const { hash, receipt } = await send({ account: owner.account, chain: sepolia, address: ERC8004_REGISTRY, abi: erc8004Abi, functionName: "register", args: [uri] });
  const [mint] = parseEventLogs({ abi: erc8004Abi, eventName: "Transfer", logs: receipt.logs });
  const agentId = mint.args.tokenId;
  console.log(`ERC-8004 ${agentName(label)} -> agent #${agentId} ${txUrl(hash)}`);
  saveDeployments((d) => {
    d.agents[name].erc8004Id = agentId.toString();
    d.agents[name].erc8004Uri = uri;
  });
  return agentId;
}

function writeAgentCard(label: string, account: Address, agentKey: Address, profile: (typeof PROFILES)[number], expiry: bigint, agentId: bigint) {
  const dir = resolve(ROOT, "web", "public", "agents");
  mkdirSync(dir, { recursive: true });
  const ens = agentName(label);
  const card = {
    protocolVersion: "0.3.0",
    name: ens,
    description: `S.P.E.A.R. bidding agent. ${profile.style} Identity, mandate and status live in ENS; its key can only act through a Bloxchain governed account.`,
    url: `${SITE}/live?agent=${label}`,
    version: "1.0.0",
    provider: { organization: "S.P.E.A.R.", url: SITE },
    documentationUrl: "https://github.com/Wilivms/spear",
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["text/plain"],
    skills: [
      {
        id: "bid-structured-notes",
        name: "Bid on structured-note auctions",
        description: `Reads a term sheet, prices it with a deterministic Monte Carlo engine and bids in Uniswap CCA auctions within its ENS mandate: ${profile.maxNotional / 10n ** 6n} USDC per product, risk class <= ${profile.maxRiskClass}, until ${new Date(Number(expiry) * 1000).toISOString()}.`,
        tags: ["structured-products", "uniswap-cca", "ens-mandate"],
      },
      {
        id: "publish-status",
        name: "Publish its last decision",
        description: `Writes its last bid decision to the ENS text record ${STATUS_KEY} of ${ens}, the only record it is allowed to write.`,
        tags: ["ens", "status"],
      },
    ],
    ens: {
      name: ens,
      principal: ownerAddress,
      governedAccount: `eip155:${sepolia.id}:${account}`,
      signingKey: `eip155:${sepolia.id}:${agentKey}`,
      mandateRecord: MANDATE_KEY,
      statusRecord: STATUS_KEY,
      erc8004: `eip155:${sepolia.id}:${ERC8004_REGISTRY}#${agentId}`,
    },
  };
  writeFileSync(resolve(dir, `${label}.json`), JSON.stringify(card, null, 2) + "\n");
}

function writeRegistrationFile(name: string, label: string, account: Address, agentId: bigint, style: string) {
  const dir = resolve(ROOT, "agents", "registration");
  mkdirSync(dir, { recursive: true });
  const file = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: `${agentName(label)}`,
    description: `S.P.E.A.R. bidding agent. ${style}`,
    image: "",
    services: [
      { name: "ENS", endpoint: `${agentName(label)}`, version: "v2" },
      { name: "A2A", endpoint: cardUrl(label), version: "0.3.0" },
      { name: "agentWallet", endpoint: `eip155:${sepolia.id}:${account}` },
    ],
    registrations: [{ agentId: Number(agentId), agentRegistry: `eip155:${sepolia.id}:${ERC8004_REGISTRY}` }],
    supportedTrust: [],
  };
  writeFileSync(resolve(dir, `${name}.json`), JSON.stringify(file, null, 2) + "\n");
}

function agentContext(label: string, account: Address, profile: (typeof PROFILES)[number], expiry: bigint, agentId: bigint) {
  return [
    `# ${agentName(label)}`,
    "",
    `S.P.E.A.R. bidding agent. ${profile.style}`,
    "",
    `- Principal: ${ownerAddress} (owns this name and the agent's account)`,
    `- Governed account (Bloxchain BasicAccount): ${account}`,
    `- Allowed calls: USDC.approve(Permit2), Permit2.approve(USDC, auction), auction.submitBid on whitelisted S.P.E.A.R. auctions, note.redeem, and setText on this name's resolver, where ENS only lets the account write \`${STATUS_KEY}\``,
    `- Owned accounts (ENSIP-28, \`${accountsKey(sepolia.id)}\`): the agent signing key, with an EIP-712 consent proof, and the governed account, listed without proof because Bloxchain accounts do not implement ERC-1271`,
    `- Mandate (data record \`${MANDATE_KEY}\`, abi.encode(maxNotional, maxRiskClass, expiry)): ${profile.maxNotional / 10n ** 6n} USDC per product, risk class <= ${profile.maxRiskClass}, expires ${new Date(Number(expiry) * 1000).toISOString()}`,
    `- ERC-8004 agent #${agentId} on Sepolia (${ERC8004_REGISTRY}), verified by ENSIP-25 record`,
    `- Source: https://github.com/Wilivms/spear`,
  ].join("\n");
}

async function setRecords() {
  const deployments = loadDeployments();
  const now = (await publicClient.getBlock()).timestamp;
  for (const profile of PROFILES) {
    const agent = deployments.agents?.[profile.name];
    if (!agent?.account) throw new Error(`${profile.name}: no Bloxchain account, run scripts/bloxchain.ts first`);
    const account = getAddress(agent.account);
    const agentId = await ensureErc8004(profile.name, profile.label);
    writeRegistrationFile(profile.name, profile.label, account, agentId, profile.style);
    const expiry = now + MANDATE_DAYS * 86_400n;
    const resolver = getAddress(agent.resolver);
    const name = dnsEncode(agentName(profile.label));
    const agentKey = getAddress(agent.agentKey);
    writeAgentCard(profile.label, account, agentKey, profile, expiry, agentId);
    const proofExpiry = now + PROOF_DAYS * 86_400n;
    const signer = signerOf(profile.name);
    const consent = await signer.signTypedData({
      domain: ACCOUNTS_DOMAIN(sepolia.id),
      types: CONSENT_TYPES,
      primaryType: "Consent",
      message: consentMessage(agentName(profile.label), sepolia.id, agentKey, proofExpiry),
    });
    const calls = [
      encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [name, 60n, account] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [name, MANDATE_KEY, encodeMandate(profile.maxNotional, profile.maxRiskClass, expiry)] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, "description", `S.P.E.A.R. bidding agent. ${profile.style}`] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, "agent-context", agentContext(profile.label, account, profile, expiry, agentId)] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, "agent-endpoint[a2a]", cardUrl(profile.label)] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [name, agentRegistrationKey(sepolia.id, ERC8004_REGISTRY, agentId), "1"] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [name, PAYMENT_PREFERENCE_KEY, paymentPreference(sepolia.id, [getAddress(SEPOLIA.mockUsdc)])] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [name, accountsKey(sepolia.id), encodeAccounts([agentKey, account])] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [name, "accounts-chains", encodeAbiParameters(parseAbiParameters("uint256"), [BigInt(sepolia.id)])] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [name, accountProofKey(sepolia.id, agentKey), encodeAccountProof(proofExpiry, consent)] }),
    ];
    const { hash } = await send({ account: owner.account, chain: sepolia, address: resolver, abi: resolverAbi, functionName: "multicall", args: [calls] });
    console.log(`records ${agentName(profile.label)} ${txUrl(hash)}`);
    saveDeployments((d) => {
      d.agents[profile.name] = { ...d.agents[profile.name], ens: agentName(profile.label), mandate: { maxNotional: profile.maxNotional.toString(), maxRiskClass: profile.maxRiskClass, expiry: expiry.toString() } };
    });
  }
}

async function ensureStatusDelegation() {
  const deployments = loadDeployments();
  for (const profile of PROFILES) {
    const agent = deployments.agents[profile.name];
    const resolver = getAddress(agent.resolver);
    const account = getAddress(agent.account);
    const delegated = await publicClient.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRoles", args: [keyResource(STATUS_KEY), ROLE_SET_TEXT, account] });
    if (delegated) continue;
    const setter = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsEncode(agentName(profile.label)), STATUS_KEY, ""] });
    const { hash } = await send({ account: owner.account, chain: sepolia, address: resolver, abi: resolverAbi, functionName: "grantSetterRoles", args: [setter, account] });
    console.log(`${agentName(profile.label)}: account ${account} may write "${STATUS_KEY}" only ${txUrl(hash)}`);
  }
}

export async function setupEns() {
  const fleetRegistry = await ensureFleetRegistry();
  await ensureParentName(fleetRegistry);
  await ensureCanonicalParent(fleetRegistry);
  for (const profile of PROFILES) {
    const resolver = await ensureAgentResolver(profile.name);
    await ensureSubname(fleetRegistry, profile.label, resolver);
  }
  await setRecords();
  await ensureStatusDelegation();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setupEns().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
