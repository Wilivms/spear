import { verifyTypedData, decodeAbiParameters, encodeAbiParameters, encodeFunctionData, getAddress, parseAbi, parseAbiParameters, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { GuardController, RuntimeRBAC } from "@bloxchain/sdk";
import { SEPOLIA, address, artifactAbi, loadDeployments, publicClient } from "./lib/env.js";
import { AGENT_ROLE, selectorOf } from "./lib/blox.js";
import {
  ACCOUNTS_DOMAIN,
  CONSENT_TYPES,
  PAYMENT_PREFERENCE_KEY,
  paymentPreference,
  ERC8004_REGISTRY,
  accountProofKey,
  accountsKey,
  consentMessage,
  decodeAccounts,
  MANDATE_KEY,
  ROLE_SET_ADDRESS,
  ROLE_SET_DATA,
  ROLE_SET_TEXT,
  STATUS_KEY,
  keyResource,
  agentRegistrationKey,
  decodeMandate,
  FLEET_LABEL,
  dnsEncode,
  erc8004Abi,
  fleetRecords,
  nodeOf,
  profileAbi,
  resolverAbi,
} from "./lib/ens.js";
import { AGENTS } from "./bloxchain.js";

const bloxAbi = parseAbi(["function owner() view returns (address)", "function isClone(address) view returns (bool)"]);
const hookAbi = artifactAbi("SpearValidationHook");

async function resolveRecord(resolver: Address, name: string, call: Hex) {
  return publicClient.readContract({ address: resolver, abi: resolverAbi, functionName: "resolve", args: [dnsEncode(name), call] });
}

async function hookPreflight(hook: Address, account: Address, label: string) {
  try {
    await publicClient.readContract({
      address: hook,
      abi: hookAbi,
      functionName: "check",
      args: [1n, account, account, encodeAbiParameters(parseAbiParameters("string"), [label])],
    });
    return "ok";
  } catch (error: any) {
    return error?.cause?.data?.errorName ?? error?.shortMessage ?? "reverted";
  }
}

async function main() {
  const d = loadDeployments();
  const owner = address("HUMAN_OWNER");
  const fleetRegistry = getAddress(d.ens.fleetRegistry);
  const rows: Record<string, unknown>[] = [];
  const failures: string[] = [];
  const expect = (ok: boolean, message: string) => ok || failures.push(message);

  for (const { name, role } of AGENTS) {
    const agent = d.agents[name];
    const label = agent.ens.split(".")[0];
    const account = getAddress(agent.account);
    const resolver = getAddress(agent.resolver);
    const node = nodeOf(agent.ens);

    const [fleet, isClone, bloxOwner] = await Promise.all([
      fleetRecords(publicClient, SEPOLIA.ethRegistry, label),
      publicClient.readContract({ address: SEPOLIA.bloxFactory, abi: bloxAbi, functionName: "isClone", args: [account] }),
      publicClient.readContract({ address: account, abi: bloxAbi, functionName: "owner" }),
    ]);
    const [addrRaw, mandateRaw, registrationRaw] = await Promise.all([
      resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "addr", args: [node] })),
      resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "data", args: [node, MANDATE_KEY] })),
      resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "text", args: [node, agentRegistrationKey(sepolia.id, ERC8004_REGISTRY, BigInt(agent.erc8004Id))] })),
    ]);
    const [accountsRaw, proofRaw, accountProofRaw] = await Promise.all(
      [accountsKey(sepolia.id), accountProofKey(sepolia.id, address(role)), accountProofKey(sepolia.id, account)].map((key) =>
        resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "data", args: [node, key] })),
      ),
    );
    const endpointRaw = await resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "text", args: [node, "agent-endpoint[a2a]"] }));
    const endpoint = decodeAbiParameters(parseAbiParameters("string"), endpointRaw)[0];
    const mcpRaw = await resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "text", args: [node, "agent-endpoint[mcp]"] }));
    const mcp = decodeAbiParameters(parseAbiParameters("string"), mcpRaw)[0];
    const preferenceRaw = await resolveRecord(resolver, agent.ens, encodeFunctionData({ abi: profileAbi, functionName: "data", args: [node, PAYMENT_PREFERENCE_KEY] }));
    const preference = decodeAbiParameters(parseAbiParameters("bytes"), preferenceRaw)[0];
    const listed = decodeAccounts(decodeAbiParameters(parseAbiParameters("bytes"), accountsRaw)[0]);
    const proof = decodeAbiParameters(parseAbiParameters("bytes"), proofRaw)[0];
    const keyVerified =
      proof.length > 2 &&
      (await (async () => {
        const [expiresAt, signature] = decodeAbiParameters(parseAbiParameters("uint256, bytes"), proof);
        const now = BigInt(Math.floor(Date.now() / 1000));
        if (expiresAt <= now || expiresAt > now + 2n * 365n * 86_400n) return false;
        return verifyTypedData({
          address: address(role),
          domain: ACCOUNTS_DOMAIN(sepolia.id),
          types: CONSENT_TYPES,
          primaryType: "Consent",
          message: consentMessage(agent.ens, sepolia.id, address(role), expiresAt),
          signature,
        });
      })());
    const accountProof = decodeAbiParameters(parseAbiParameters("bytes"), accountProofRaw)[0];
    const resolvedAddr = decodeAbiParameters(parseAbiParameters("address"), addrRaw)[0];
    const mandate = decodeMandate(decodeAbiParameters(parseAbiParameters("bytes"), mandateRaw)[0]);
    const registration = decodeAbiParameters(parseAbiParameters("string"), registrationRaw)[0];
    const erc8004Owner = await publicClient.readContract({ address: ERC8004_REGISTRY, abi: erc8004Abi, functionName: "ownerOf", args: [BigInt(agent.erc8004Id)] });

    const agentKey = address(role);
    const writers = await Promise.all(
      [account, agentKey].map((who) =>
        publicClient.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRootRoles", args: [ROLE_SET_DATA | ROLE_SET_ADDRESS, who] }),
      ),
    );
    const statusDelegated = await publicClient.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRoles", args: [keyResource(STATUS_KEY), ROLE_SET_TEXT, account] });
    const ownerCanWrite = await publicClient.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRootRoles", args: [ROLE_SET_DATA, owner] });

    const rbac = new RuntimeRBAC(publicClient, undefined, account, sepolia, owner);
    const guard = new GuardController(publicClient, undefined, account, sepolia, owner);
    const agentWallets = await rbac.getAuthorizedWallets(AGENT_ROLE, owner);
    const bidTargets = await guard.getFunctionWhitelistTargets(selectorOf("submitBid"), owner);

    const preflight: Record<string, string> = {};
    for (const [key, product] of Object.entries<any>(d.products ?? {})) {
      preflight[key] = await hookPreflight(getAddress(product.hook), account, label);
    }

    expect(getAddress(fleet.registry) === fleetRegistry, `${name}: ${FLEET_LABEL}.eth does not point to the fleet subregistry`);
    expect(getAddress(fleet.owner) === owner, `${name}: ENS name not owned by HUMAN_OWNER`);
    expect(getAddress(fleet.resolver) === resolver, `${name}: ENS name points to another resolver`);
    expect(getAddress(resolvedAddr) === account, `${name}: addr record is not the Bloxchain account`);
    expect(isClone, `${name}: account is not an official Bloxchain clone`);
    expect(getAddress(bloxOwner) === owner, `${name}: Bloxchain account not owned by HUMAN_OWNER`);
    expect(!writers[0] && !writers[1], `${name}: the agent can write its own ENS records`);
    expect(listed.includes(address(role)) && listed.includes(account), `${name}: ENSIP-28 accounts list incomplete`);
    expect(preference.toLowerCase() === paymentPreference(sepolia.id, [getAddress(SEPOLIA.mockUsdc)]).toLowerCase(), `${name}: ENSIP-31 payment preference is not Sepolia USDC`);
    expect(endpoint.endsWith(`/agents/${label}/.well-known/agent-card.json`), `${name}: agent-endpoint[a2a] does not point to the agent card`);
    expect(mcp.endsWith(`/api/agents/${label}/mcp`), `${name}: agent-endpoint[mcp] does not point to the MCP server`);
    expect(keyVerified, `${name}: ENSIP-28 consent proof of the agent key does not verify`);
    expect(statusDelegated, `${name}: the account cannot publish ${STATUS_KEY}`);
    expect(ownerCanWrite, `${name}: HUMAN_OWNER cannot write the mandate`);
    expect(mandate !== undefined, `${name}: no mandate record`);
    expect(registration === "1", `${name}: ENSIP-25 record missing`);
    expect(getAddress(erc8004Owner) === owner, `${name}: ERC-8004 agent not owned by HUMAN_OWNER`);
    expect(agentWallets.length === 1 && getAddress(agentWallets[0]) === agentKey, `${name}: SPEAR_AGENT role does not hold exactly the agent key`);

    rows.push({
      name: agent.ens,
      account: `${account.slice(0, 10)}…`,
      isClone,
      principal: getAddress(fleet.owner) === owner && getAddress(bloxOwner) === owner ? "HUMAN_OWNER" : "MISMATCH",
      "cap USDC": mandate ? Number(mandate.maxNotional / 10n ** 6n) : "-",
      risk: mandate?.maxRiskClass ?? "-",
      expires: mandate ? new Date(Number(mandate.expiry) * 1000).toISOString().slice(0, 16) : "-",
      "agent writes mandate": writers.some(Boolean),
      "agent writes status": statusDelegated,
      a2a: endpoint ? "card" : "-",
      mcp: mcp ? "server" : "-",
      "ENSIP-31": preference.length > 2 ? "USDC" : "-",
      "ENSIP-28 key": keyVerified ? "verified" : "invalid",
      "ENSIP-28 account": accountProof.length > 2 ? "proof" : "unverified",
      erc8004: `#${agent.erc8004Id}`,
      auctions: bidTargets.length,
      ...Object.fromEntries(Object.entries(preflight).map(([k, v]) => [`hook ${k}`, v])),
    });
  }

  console.table(rows);
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
  console.log("all identity and mandate checks passed");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
