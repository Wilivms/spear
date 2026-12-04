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
