import { afterEach, describe, expect, it } from "vitest";
import { redact, rpcUrls } from "./env.js";
import { isRpcFailure } from "./forge.js";

const saved = { ...process.env };
const FAKE = "https://eth-sepolia.example-rpc.io/v2/abcdefghijklmnopqrstuvwxyz012345";

describe("rpc order and redaction", () => {
  afterEach(() => {
    process.env = { ...saved };
  });

  it("puts the primary first, then Tenderly and publicnode", () => {
    delete process.env.SPEAR_RPC_URL;
    delete process.env.SPEAR_RPC_URLS;
    process.env.SEPOLIA_RPC_URL_PRIMARY = FAKE;
    process.env.SEPOLIA_RPC_URL = "https://sepolia.rpc.thirdweb.com";
    expect(rpcUrls()).toEqual([FAKE, "https://sepolia.gateway.tenderly.co", "https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.rpc.thirdweb.com"]);
  });

  it("uses an explicit list when given", () => {
    process.env.SPEAR_RPC_URLS = "http://127.0.0.1:8550, http://127.0.0.1:8546";
    expect(rpcUrls()).toEqual(["http://127.0.0.1:8550", "http://127.0.0.1:8546"]);
  });

  it("hides the key in any text", () => {
    delete process.env.SPEAR_RPC_URLS;
    delete process.env.SPEAR_RPC_URL;
    process.env.SEPOLIA_RPC_URL_PRIMARY = FAKE;
    const out = redact(`HTTP request failed.\nURL: ${FAKE}\nkey abcdefghijklmnopqrstuvwxyz012345 again`);
    expect(out).not.toContain("abcdefghijklmnopqrstuvwxyz012345");
    expect(out).toContain("eth-sepolia.example-rpc.io/<hidden>");
  });

  it("classifies RPC failures, not reverts", () => {
    expect(isRpcFailure("HTTP error 429 with body: Rate limit exceeded")).toBe(true);
    expect(isRpcFailure("error sending request for url")).toBe(true);
    expect(isRpcFailure("server returned an error response: error code -32001: block not found: 0xbb3c6a")).toBe(true);
    expect(isRpcFailure("script failed: revert: NotOwner")).toBe(false);
  });
});

describe("transaction fees", () => {
  it("never signs below 0.01 gwei, and keeps 20 times the base fee above that", async () => {
    const { maxFeeFor, PRIORITY_FEE, MIN_MAX_FEE } = await import("./env.js");
    expect(maxFeeFor(96n)).toBe(MIN_MAX_FEE + PRIORITY_FEE);
    expect(maxFeeFor(205n)).toBe(10_000_000n + 2_000n);
    expect(maxFeeFor(1_000_000n)).toBe(20_000_000n + 2_000n);
  });
  it("replaces the stuck nonce 209 (max fee 96 wei, tip 8 wei): both fees at least 10% higher", async () => {
    const { maxFeeFor, PRIORITY_FEE } = await import("./env.js");
    expect(maxFeeFor(205n) * 10n >= 96n * 11n).toBe(true);
    expect(PRIORITY_FEE * 10n >= 8n * 11n).toBe(true);
  });
});
