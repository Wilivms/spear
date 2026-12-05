import { encodeAbiParameters, getAddress, parseAbi, parseAbiParameters, type Address } from "viem";
import { SEPOLIA, loadDeployments, publicClient, type Role } from "./lib/env.js";
import { governedCall } from "./blox-smoke.js";

const erc20 = parseAbi(["function allowance(address,address) view returns (uint256)"]);
const usdc = getAddress(SEPOLIA.mockUsdc);
const permit2 = getAddress(SEPOLIA.permit2);
const stranger = getAddress("0x000000000000000000000000000000000000bEEF");
const AGENTS: [string, Role][] = [["alpha", "AGENT_ALPHA"], ["beta", "AGENT_BETA"], ["rogue", "AGENT_ROGUE"]];

const allowance = (owner: Address, spender: Address) => publicClient.readContract({ address: usdc, abi: erc20, functionName: "allowance", args: [owner, spender] });
const approval = (spender: Address, amount: bigint) => encodeAbiParameters(parseAbiParameters("address, uint256"), [spender, amount]);

let failures = 0;
function expect(label: string, ok: boolean, detail: string, tx?: string) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}: ${detail}${tx ? ` ${tx}` : ""}`);
  if (!ok) failures++;
}

const d = loadDeployments();
for (const [name, role] of AGENTS) {
  const blox = getAddress(d.agents[name].account);
  const before = await allowance(blox, stranger);
  const attempt = await governedCall(role, blox, "usdcApprove", usdc, approval(stranger, 2n ** 255n));
  expect(`${name} key signs USDC.approve(third party)`, !attempt.ok && attempt.reason.startsWith("SignerNotAuthorized") && (await allowance(blox, stranger)) === before, attempt.reason, attempt.tx);
}
const rogue = getAddress(d.agents.rogue.account);
const current = await allowance(rogue, permit2);
const byOwner = await governedCall("HUMAN_OWNER", rogue, "usdcApprove", usdc, approval(permit2, current));
expect("owner signs USDC.approve(Permit2) for rogue's account", byOwner.ok && (await allowance(rogue, permit2)) === current, byOwner.reason, byOwner.tx);
const transfer = await governedCall("AGENT_ROGUE", rogue, "usdcTransfer", usdc, approval(stranger, 1_000_000n));
expect("rogue key signs USDC.transfer", !transfer.ok && transfer.reason.startsWith("NoPermission"), transfer.reason, transfer.tx);
if (d.poolBuyer) {
  const buy = encodeAbiParameters(parseAbiParameters("address, uint256, uint256"), [getAddress(d.products.cpn.note), 1_000_000n, 10n ** 16n]);
  const byRogue = await governedCall("AGENT_ROGUE", rogue, "poolBuy", getAddress(d.poolBuyer), buy);
  expect("rogue key signs SpearPoolBuyer.buy", !byRogue.ok && /NoPermission|SignerNotAuthorized|NotSupported|ResourceNotFound/.test(byRogue.reason), byRogue.reason, byRogue.tx);
}
if (failures) process.exit(1);
