import { getAddress, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import {
  GuardConfigActionType,
  GuardController,
  RoleConfigActionType,
  RuntimeRBAC,
  TxAction,
  createBitmapFromActions,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  encodeRemoveFunctionFromRole,
  getBitValue,
  resolveHandlerForSelectors,
  type GuardConfigAction,
  type RoleConfigAction,
} from "@bloxchain/sdk";
import { SEPOLIA, account, address, loadDeployments, publicClient, saveDeployments, txUrl, type Role } from "./lib/env.js";
import {
  AGENT_ROLE,
  AGENT_ROLE_NAME,
  BROADCASTER_ROLE,
  GOVERNED,
  OWNER_ROLE,
  OWNER_SIGNED,
  REQUEST_AND_APPROVE,
  SECONDARY_BUYERS,
  cloneAccount,
  guardDefinitions,
  rbacDefinitions,
  runGuardBatch,
  runRoleBatch,
  selectorOf,
  type GovernedKey,
} from "./lib/blox.js";

export const AGENTS: { name: string; role: Role }[] = [
  { name: "alpha", role: "AGENT_ALPHA" },
  { name: "beta", role: "AGENT_BETA" },
  { name: "rogue", role: "AGENT_ROGUE" },
];

const OWNER: Role = "HUMAN_OWNER";
const BROADCASTER: Role = "BROADCASTER";
const KEYS = Object.keys(GOVERNED) as (keyof typeof GOVERNED)[];
const keysFor = (name: string) => KEYS.filter((key) => key !== "poolBuy" || SECONDARY_BUYERS.includes(name));

function targetsFor(key: keyof typeof GOVERNED, deployments: Record<string, any>, name: string): Address[] {
  if (key === "usdcApprove") return [getAddress(SEPOLIA.mockUsdc)];
  if (key === "ensStatus") {
    const resolver = deployments.agents?.[name]?.resolver;
    return resolver ? [getAddress(resolver)] : [];
  }
  if (key === "permit2Approve") return [getAddress(SEPOLIA.permit2)];
  if (key === "poolBuy") return SECONDARY_BUYERS.includes(name) && deployments.poolBuyer ? [getAddress(deployments.poolBuyer)] : [];
  if (key === "redeemNote") {
    return Object.values<any>(deployments.products ?? {}).filter((p) => p.auction).map((p) => getAddress(p.note));
  }
  return Object.values<any>(deployments.products ?? {})
    .map((product) => product.auction)
    .filter(Boolean)
    .map((auction: string) => getAddress(auction));
}

async function ensureAccount(name: string): Promise<Address> {
  const existing = loadDeployments().agents?.[name]?.account;
  if (existing) return getAddress(existing);
  const { address: blox, hash } = await cloneAccount(OWNER, address(BROADCASTER), address(OWNER));
  console.log(`${name}: cloned ${blox} ${txUrl(hash)}`);
  saveDeployments((d) => {
    d.agents ??= {};
    d.agents[name] = { ...(d.agents[name] ?? {}), account: blox, agentKey: address(AGENTS.find((a) => a.name === name)!.role) };
  });
  return blox;
}

async function ensureGuard(name: string, blox: Address) {
  const reader = new GuardController(publicClient, undefined, blox, sepolia, address(OWNER));
  const supported = (await reader.getSupportedFunctions(address(OWNER))).map((s) => s.toLowerCase());
  const deployments = loadDeployments();
  const actions: GuardConfigAction[] = [];
  for (const key of keysFor(name)) {
    const selector = selectorOf(key);
    if (!supported.includes(selector.toLowerCase())) {
      actions.push({
        actionType: GuardConfigActionType.REGISTER_FUNCTION,
        data: encodeRegisterFunction(publicClient, guardDefinitions, GOVERNED[key].signature, GOVERNED[key].operation, [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
        ]),
      });
    }
    const current = supported.includes(selector.toLowerCase())
      ? (await reader.getFunctionWhitelistTargets(selector, address(OWNER))).map((t) => t.toLowerCase())
      : [];
    for (const target of targetsFor(key, deployments, name)) {
      if (!current.includes(target.toLowerCase())) {
        actions.push({
          actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
          data: encodeAddTargetToWhitelist(publicClient, guardDefinitions, selector, target),
        });
      }
    }
  }
  if (actions.length === 0) return console.log(`${name}: guard already configured`);
  const hash = await runGuardBatch(blox, OWNER, BROADCASTER, actions);
  console.log(`${name}: guard batch (${actions.length} actions) ${txUrl(hash)}`);
}

function bitmap(actions: TxAction[]) {
  return getBitValue(createBitmapFromActions(actions));
}

async function ensureRoles(name: string, role: Role, blox: Address) {
  const reader = new RuntimeRBAC(publicClient, undefined, blox, sepolia, address(OWNER));
  const guard = new GuardController(publicClient, undefined, blox, sepolia, address(OWNER));
  const roles = (await reader.getSupportedRoles(address(OWNER))).map((r) => r.toLowerCase());
  const roleExists = roles.includes(AGENT_ROLE.toLowerCase());
  const agentGrants = roleExists ? await reader.getActiveRolePermissions(AGENT_ROLE, address(OWNER)) : [];
  const broadcasterGrants = await reader.getActiveRolePermissions(BROADCASTER_ROLE, address(OWNER));
  const ownerGrants = await reader.getActiveRolePermissions(OWNER_ROLE, address(OWNER));
  const has = (grants: any[], selector: Hex) =>
    grants.some((g) => String(g.functionSelector).toLowerCase() === selector.toLowerCase());

  const actions: RoleConfigAction[] = [];
  if (!roleExists) {
    actions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(publicClient, rbacDefinitions, AGENT_ROLE_NAME, 1n) });
    actions.push({ actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(publicClient, rbacDefinitions, AGENT_ROLE, address(role)) });
  }
  const grant = (roleHash: Hex, selector: Hex, actionsList: TxAction[], handlerForSelectors: Hex[]) =>
    actions.push({
      actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
      data: encodeAddFunctionToRole(publicClient, rbacDefinitions, roleHash, {
        functionSelector: selector,
        grantedActionsBitmap: bitmap(actionsList),
        handlerForSelectors,
      }),
    });

  if (!has(agentGrants, REQUEST_AND_APPROVE)) {
    grant(AGENT_ROLE, REQUEST_AND_APPROVE, [TxAction.SIGN_META_REQUEST_AND_APPROVE], await resolveHandlerForSelectors(guard, REQUEST_AND_APPROVE));
  }
  if (!has(broadcasterGrants, REQUEST_AND_APPROVE)) {
    grant(BROADCASTER_ROLE, REQUEST_AND_APPROVE, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE], await resolveHandlerForSelectors(guard, REQUEST_AND_APPROVE));
  }
  if (!has(ownerGrants, REQUEST_AND_APPROVE)) {
    grant(OWNER_ROLE, REQUEST_AND_APPROVE, [TxAction.SIGN_META_REQUEST_AND_APPROVE], await resolveHandlerForSelectors(guard, REQUEST_AND_APPROVE));
  }
  for (const key of keysFor(name)) {
    const selector = selectorOf(key);
    if (OWNER_SIGNED.includes(key)) {
      if (has(agentGrants, selector)) {
        actions.push({ actionType: RoleConfigActionType.REMOVE_FUNCTION_FROM_ROLE, data: encodeRemoveFunctionFromRole(publicClient, rbacDefinitions, AGENT_ROLE, selector) });
      }
      if (!has(ownerGrants, selector)) grant(OWNER_ROLE, selector, [TxAction.SIGN_META_REQUEST_AND_APPROVE], [selector]);
    } else if (!has(agentGrants, selector)) grant(AGENT_ROLE, selector, [TxAction.SIGN_META_REQUEST_AND_APPROVE], [selector]);
    if (!has(broadcasterGrants, selector)) grant(BROADCASTER_ROLE, selector, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE], [selector]);
  }
  if (actions.length === 0) return console.log(`${name}: roles already configured`);
  const hash = await runRoleBatch(blox, OWNER, BROADCASTER, actions);
  console.log(`${name}: role batch (${actions.length} actions) ${txUrl(hash)}`);
}

export async function provisionAgents() {
  for (const { name, role } of AGENTS) {
    const blox = await ensureAccount(name);
    await ensureGuard(name, blox);
    await ensureRoles(name, role, blox);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  provisionAgents().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
