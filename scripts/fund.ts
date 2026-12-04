import { formatEther, parseAbi, parseEther, parseUnits, type Address } from "viem";
import { ROLES, SEPOLIA, address, fees, loadDeployments, publicClient, txUrl, walletClient } from "./lib/env.js";

const GAS_PER_ROLE: Record<string, bigint> = {
  HUMAN_OWNER: parseEther("0.008"),
  BROADCASTER: parseEther("0.015"),
  FIXING_AGENT: parseEther("0.002"),
  AGENT_ALPHA: parseEther("0.001"),
  AGENT_BETA: parseEther("0.001"),
  AGENT_ROGUE: parseEther("0.001"),
};

const USDC_MINTS: { label: string; to: Address; amount: bigint }[] = [];

const usdcAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function balanceOf(address) view returns (uint256)",
]);

async function main() {
  const deployer = walletClient("DEPLOYER");
  const balance = await publicClient.getBalance({ address: deployer.account.address });
  console.log(`DEPLOYER balance: ${formatEther(balance)} ETH`);

  for (const role of ROLES) {
    const target = GAS_PER_ROLE[role];
    if (!target) continue;
    const to = address(role);
    const current = await publicClient.getBalance({ address: to });
    if (current >= target) {
      console.log(`${role.padEnd(12)} ${formatEther(current)} ETH, skip`);
      continue;
    }
    const hash = await deployer.sendTransaction({ to, value: target - current, ...(await fees()) });
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`${role.padEnd(12)} +${formatEther(target - current)} ETH ${txUrl(hash)}`);
  }

  const deployments = loadDeployments();
  USDC_MINTS.push({ label: "HUMAN_OWNER", to: address("HUMAN_OWNER"), amount: parseUnits("1000000", 6) });
  for (const [name, agent] of Object.entries<any>(deployments.agents ?? {})) {
    if (agent.account) USDC_MINTS.push({ label: name, to: agent.account, amount: parseUnits(String(agent.usdc ?? 100000), 6) });
  }

  for (const { label, to, amount } of USDC_MINTS) {
    const current = await publicClient.readContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "balanceOf", args: [to] });
    if (current >= amount) {
      console.log(`USDC ${label.padEnd(12)} ${current / 10n ** 6n} USDC, skip`);
      continue;
    }
    const hash = await deployer.writeContract({ address: SEPOLIA.mockUsdc, abi: usdcAbi, functionName: "mint", args: [to, amount - current], ...(await fees()) });
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`USDC ${label.padEnd(12)} +${(amount - current) / 10n ** 6n} ${txUrl(hash)}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
