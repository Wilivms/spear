import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedPoolTxs } from "./forge.js";
import { banner } from "./director.js";

describe("pool banner links", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads the pool creation and liquidity hashes from the forge broadcast", () => {
    const file = join(mkdtempSync(join(tmpdir(), "seed-")), "run-latest.json");
    writeFileSync(file, JSON.stringify({ transactions: [{ function: "mint(address,uint256)", hash: "0x01" }, { function: "initializePool((address,address,uint24,int24,address),uint160)", hash: "0x02" }, { function: "modifyLiquidities(bytes,uint256)", hash: "0x03" }] }));
    expect(seedPoolTxs(file)).toEqual({ initializeTx: "0x02", liquidityTx: "0x03" });
    expect(seedPoolTxs(join(tmpdir(), "missing-run.json"))).toEqual({});
  });

  it("prints the Etherscan links under the banner", () => {
    const out = vi.spyOn(console, "log").mockImplementation(() => undefined);
    banner("UNISWAP V4 POOL: SHARK-FIN NOTE", "Etherscan (link in the terminal)", ["pool created: https://sepolia.etherscan.io/tx/0x02"]);
    const printed = String(out.mock.calls[0][0]);
    expect(printed.trimEnd().split("\n").at(-1)).toBe("↳ pool created: https://sepolia.etherscan.io/tx/0x02");
  });
});
