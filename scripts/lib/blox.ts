import { createRequire } from "node:module";
import { keccak256, stringToHex, toFunctionSelector, type Address, type Hex, type TransactionReceipt } from "viem";
import { sepolia } from "viem/chains";
import {
  BasicFactory,
  EngineBlox,
  GuardController,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC_SEL,
  GUARD_CONTROLLER_OPERATION_TYPES as GC_OP,
  MetaTransactionSigner,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RBAC_SEL,
  RUNTIME_RBAC_OPERATION_TYPES as RBAC_OP,
  RuntimeRBAC,
  TxAction,
  assertInnerSuccess,
  basicFactorySendGasLimit,
  getOfficialAddress,
  guardConfigBatchExecutionParams,
  metaTxDeadlineFor,
  resolveOfficialNetwork,
  roleConfigBatchExecutionParams,
  ALL_ERROR_ABI,
  type GuardConfigAction,
  type OfficialAddressesFile,
  type RoleConfigAction,
} from "@bloxchain/sdk";
import { account, publicClient, walletClient, type Role } from "./env.js";

const require = createRequire(import.meta.url);
const official = require("@bloxchain/contracts/official-deployed-addresses.json") as OfficialAddressesFile;

export const network = resolveOfficialNetwork(official, sepolia.id);
export const guardDefinitions = getOfficialAddress(network, "GuardControllerDefinitions");
export const rbacDefinitions = getOfficialAddress(network, "RuntimeRBACDefinitions");
export const bloxFactoryAddress = getOfficialAddress(network, "BasicFactory");

export const AGENT_ROLE_NAME = "SPEAR_AGENT";
export const AGENT_ROLE = keccak256(stringToHex(AGENT_ROLE_NAME));
export const OWNER_ROLE = EngineBlox.OWNER_ROLE;
export const BROADCASTER_ROLE = EngineBlox.BROADCASTER_ROLE;
export const REQUEST_AND_APPROVE = GC_SEL.REQUEST_AND_APPROVE_EXECUTION_SELECTOR;

export const GOVERNED = {
  usdcApprove: { signature: "approve(address,uint256)", operation: "SPEAR_USDC_APPROVE" },
  permit2Approve: { signature: "approve(address,address,uint160,uint48)", operation: "SPEAR_PERMIT2_APPROVE" },
  submitBid: { signature: "submitBid(uint256,uint128,address,uint256,bytes)", operation: "SPEAR_SUBMIT_BID" },
} as const;

export type GovernedKey = keyof typeof GOVERNED;

export const selectorOf = (key: GovernedKey) => toFunctionSelector(GOVERNED[key].signature);
export const operationOf = (key: GovernedKey) => keccak256(stringToHex(GOVERNED[key].operation));

const META_TX_TTL = 600;
const BATCH_GAS = 3_000_000n;

export async function cloneAccount(owner: Role, broadcaster: Address, recovery: Address): Promise<{ address: Address; hash: Hex }> {
  const factory = new BasicFactory(publicClient, walletClient(owner), bloxFactoryAddress, sepolia, basicFactorySendGasLimit(network));
  const result = await factory.cloneBlox(
    { initialOwner: account(owner).address, broadcaster, recovery, timeLockPeriodSec: 86_400n },
    { from: account(owner).address, gas: basicFactorySendGasLimit(network), simulationMode: "skip" },
  );
  const receipt = await result.wait();
  const address = factory.cloneAddressFromReceipt(receipt);
  if (!address) throw new Error(`cloneBlox ${result.hash} emitted no BloxCloned event`);
  return { address, hash: result.hash };
}

async function signAsOwner(
  blox: Address,
  owner: Role,
  batch: { handlerSelector: Hex; operationType: Hex; executionSelector: Hex; executionParams: Hex },
) {
  const signerAccount = account(owner);
  const reader = new GuardController(publicClient, undefined, blox, sepolia);
  const params = await reader.createMetaTxParams(
    blox,
    batch.handlerSelector,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    await metaTxDeadlineFor(publicClient, META_TX_TTL),
    0n,
    signerAccount.address,
  );
  const signer = new MetaTransactionSigner(publicClient, undefined, blox, sepolia);
  const unsigned = await signer.createUnsignedMetaTransactionForNew(
    {
      requester: signerAccount.address,
      target: blox,
      value: 0n,
      gasLimit: BATCH_GAS,
      operationType: batch.operationType,
      executionSelector: batch.executionSelector,
      executionParams: batch.executionParams,
    },
    params,
  );
  return signWith(signer, unsigned, owner);
}

async function signWith(signer: MetaTransactionSigner, unsigned: Awaited<ReturnType<MetaTransactionSigner["createUnsignedMetaTransactionForNew"]>>, role: Role) {
  const key = process.env[`${role}_PRIVATE_KEY`] as Hex;
  return signer.signMetaTransaction(unsigned, account(role).address, key);
}

function assertInner(receipt: TransactionReceipt, blox: Address) {
  assertInnerSuccess(receipt, { address: blox, abi: ALL_ERROR_ABI });
}

export async function runGuardBatch(blox: Address, owner: Role, broadcaster: Role, actions: GuardConfigAction[]) {
  const signed = await signAsOwner(blox, owner, {
    handlerSelector: GC_SEL.GUARD_CONFIG_BATCH_META_SELECTOR,
    operationType: GC_OP.CONTROLLER_CONFIG_BATCH,
    executionSelector: GC_SEL.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
    executionParams: guardConfigBatchExecutionParams(publicClient, guardDefinitions, actions),
  });
  const controller = new GuardController(publicClient, walletClient(broadcaster), blox, sepolia);
  const result = await controller.guardConfigBatchRequestAndApprove(signed, {
    from: account(broadcaster).address,
    gas: BATCH_GAS + 2_000_000n,
    simulationMode: "warn-only",
  });
  const receipt = await result.wait();
  assertInner(receipt, blox);
  return result.hash;
}

export async function runRoleBatch(blox: Address, owner: Role, broadcaster: Role, actions: RoleConfigAction[]) {
  const signed = await signAsOwner(blox, owner, {
    handlerSelector: RBAC_SEL.ROLE_CONFIG_BATCH_META_SELECTOR,
    operationType: RBAC_OP.ROLE_CONFIG_BATCH,
    executionSelector: RBAC_SEL.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
    executionParams: roleConfigBatchExecutionParams(publicClient, rbacDefinitions, actions),
  });
  const rbac = new RuntimeRBAC(publicClient, walletClient(broadcaster), blox, sepolia);
  const result = await rbac.roleConfigBatchRequestAndApprove(signed, {
    from: account(broadcaster).address,
    gas: BATCH_GAS + 2_000_000n,
    simulationMode: "warn-only",
  });
  const receipt = await result.wait();
  assertInner(receipt, blox);
  return result.hash;
}

export async function executeAsAgent(params: {
  blox: Address;
  agent: Role;
  broadcaster: Role;
  target: Address;
  key: GovernedKey;
  executionParams: Hex;
  gasLimit?: bigint;
}): Promise<{ hash: Hex; receipt: TransactionReceipt }> {
  const agentAccount = account(params.agent);
  const reader = new GuardController(publicClient, undefined, params.blox, sepolia);
  const metaTxParams = await reader.createMetaTxParams(
    params.blox,
    REQUEST_AND_APPROVE,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    await metaTxDeadlineFor(publicClient, META_TX_TTL),
    0n,
    agentAccount.address,
  );
  const signer = new MetaTransactionSigner(publicClient, undefined, params.blox, sepolia);
  const unsigned = await signer.createUnsignedMetaTransactionForNew(
    {
      requester: agentAccount.address,
      target: params.target,
      value: 0n,
      gasLimit: params.gasLimit ?? 1_500_000n,
      operationType: operationOf(params.key),
      executionSelector: selectorOf(params.key),
      executionParams: params.executionParams,
    },
    metaTxParams,
  );
  const signed = await signWith(signer, unsigned, params.agent);
  const controller = new GuardController(publicClient, walletClient(params.broadcaster), params.blox, sepolia);
  const result = await controller.requestAndApproveExecution(signed, {
    from: account(params.broadcaster).address,
    gas: (params.gasLimit ?? 1_500_000n) + 1_500_000n,
    simulationMode: "warn-only",
  });
  const receipt = await result.wait();
  return { hash: result.hash, receipt };
}
