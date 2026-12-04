import { describe, expect, it } from "vitest";
import { namehash } from "viem/ens";
import { decodeAccounts, dnsEncode, encodeAccounts, nodeOf, paymentPreference } from "./ens.js";

describe("ENS encodings", () => {
  it("matches the ENSIP-31 example for USDC on Ethereum", () => {
    expect(paymentPreference(1, ["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"])).toBe("0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
  });

  it("computes two-level namehash and DNS encoding", () => {
    expect(nodeOf("alpha.spear.eth")).toBe(namehash("alpha.spear.eth"));
    expect(dnsEncode("alpha.spear.eth")).toBe("0x05616c7068610573706561720365746800");
  });

  it("encodes ENSIP-28 account lists as 32-byte words", () => {
    const accounts = ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"] as const;
    const raw = encodeAccounts([...accounts]);
    expect((raw.length - 2) / 2).toBe(64);
    expect(decodeAccounts(raw)).toEqual([...accounts]);
  });
});
