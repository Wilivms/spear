import { describe, expect, it } from "vitest";
import { classify } from "./fleet";

describe("classify agent-status", () => {
  it("reads an accepted bid", () => {
    expect(classify("bid 10000 USDC at max 100.92 on Capital-Protected Note, accepted")).toEqual({ kind: "accepted", product: "Capital-Protected Note", reason: "" });
  });
  it("reads a hook refusal in plain words", () => {
    const r = classify("bid 5000 USDC at max 100.89 on Capital-Protected Note, rejected: hook: NotionalCapExceeded(5000000000, 1000000000)");
    expect(r.kind).toBe("refused");
    expect(r.reason).toBe("refused by the hook (NotionalCapExceeded): 5,000 USDC bid, mandate cap 1,000 USDC");
    expect(classify("bid 5000 USDC at max 103.79 on Knock-In Reverse Convertible, rejected: hook: RiskClassTooHigh(3, 1)").reason).toBe("refused by the hook (RiskClassTooHigh): product risk class 3, mandate allows up to 1");
  });
  it("reads an abstention", () => {
    expect(classify("abstained on Knock-In Reverse Convertible: risk class 3 above mandate 2")).toEqual({ kind: "abstained", product: "Knock-In Reverse Convertible", reason: "risk class 3 above mandate 2" });
  });
  it("keeps an unknown text as is", () => {
    expect(classify("hello").kind).toBe("other");
  });
});
