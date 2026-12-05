import { encodeAbiParameters, getAddress, maxUint256, parseAbi, parseAbiParameters, type Address } from "viem";
import { readInnerOutcomes, txStatusName } from "@bloxchain/sdk";
import { SEPOLIA, loadDeployments, publicClient, txUrl, type Role } from "./lib/env.js";
import { executeAsAgent, type GovernedKey } from "./lib/blox.js";
import { MANDATE_KEY, STATUS_KEY, agentName, dnsEncode, encodeMandate } from "./lib/ens.js";

const erc20 = parseAbi(["function allowance(address,address) view returns (uint256)"]);

export async function governedCall(agent: Role, blox: Address, key: GovernedKey, target: Address, executionParams: `0x${string}`) {
  const { hash, receipt, rejection } = await executeAsAgent({
    blox,
    agent,
    broadcaster: "BROADCASTER",
    target,
    key,
    executionParams,
    sendRejected: true,
  });
  const inner = receipt ? readInnerOutcomes(receipt, { address: blox }).map((o: any) => txStatusName(o.status)) : [];
  const ok = receipt?.status === "success" && inner.includes("COMPLETED") && !rejection;
  const reason = rejection ? `${rejection.errorName} ${JSON.stringify(rejection.args ?? [], (_, v) => (typeof v === "bigint" ? v.toString() : v))}` : inner.join(",");
  return { ok, reason, tx: hash ? txUrl(hash) : undefined };
}

async function main() {
  const d = loadDeployments();
  const alpha = getAddress(d.agents.alpha.account);
  const rogue = getAddress(d.agents.rogue.account);
  const usdc = getAddress(SEPOLIA.mockUsdc);
  const permit2 = getAddress(SEPOLIA.permit2);

  const approve = encodeAbiParameters(parseAbiParameters("address, uint256"), [permit2, maxUint256]);
  const allowed = await governedCall("HUMAN_OWNER", alpha, "usdcApprove", usdc, approve);
  console.log("OWNER approves USDC -> Permit2 for ALPHA's account:", allowed);
  const allowance = await publicClient.readContract({ address: usdc, abi: erc20, functionName: "allowance", args: [alpha, permit2] });
  console.log("allowance(alpha, permit2) =", allowance === maxUint256 ? "max" : allowance.toString());

  const stranger = "0x000000000000000000000000000000000000dEaD";
  const drain = encodeAbiParameters(parseAbiParameters("address, uint256"), [stranger, maxUint256]);
  const toStranger = await governedCall("AGENT_ROGUE", rogue, "usdcApprove", getAddress(SEPOLIA.ethRegistrar), drain);
  console.log("ROGUE approve on a non-whitelisted target:", toStranger);

  const transfer = encodeAbiParameters(parseAbiParameters("address, uint256"), [stranger, 1_000_000n]);
  const send = await governedCall("AGENT_ROGUE", rogue, "usdcTransfer", usdc, transfer);
  console.log("ROGUE transfer USDC to a random address:", send);

  const wrongKey = await governedCall("AGENT_ROGUE", alpha, "usdcApprove", usdc, drain);
  console.log("ROGUE key signing for ALPHA's account:", wrongKey);

  const alphaResolver = getAddress(d.agents.alpha.resolver);
  const alphaName = dnsEncode(agentName(d.agents.alpha.ens.split(".")[0]));
  const status = encodeAbiParameters(parseAbiParameters("bytes, string, string"), [alphaName, STATUS_KEY, "smoke test: status written by the governed account"]);
  console.log("ALPHA writes its agent-status:", await governedCall("AGENT_ALPHA", alpha, "ensStatus", alphaResolver, status));

  const fat = encodeAbiParameters(parseAbiParameters("bytes, string, bytes"), [alphaName, MANDATE_KEY, encodeMandate(maxUint256 >> 128n, 255, maxUint256 >> 192n)]);
  console.log("ALPHA rewrites its own mandate:", await governedCall("AGENT_ALPHA", alpha, "ensData", alphaResolver, fat));

  const description = encodeAbiParameters(parseAbiParameters("bytes, string, string"), [alphaName, "description", "unlimited mandate"]);
  console.log("ALPHA writes another text record:", await governedCall("AGENT_ALPHA", alpha, "ensStatus", alphaResolver, description));

  const rogueOnAlpha = encodeAbiParameters(parseAbiParameters("bytes, string, string"), [alphaName, STATUS_KEY, "written by rogue"]);
  console.log("ROGUE writes ALPHA's agent-status:", await governedCall("AGENT_ROGUE", rogue, "ensStatus", alphaResolver, rogueOnAlpha));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
