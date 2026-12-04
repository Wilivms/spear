import { describe, expect, it } from "vitest";
import { tally } from "../src/vote.js";
import type { Translation } from "../src/translate.js";
import { FIN, KIRC } from "./fixtures.js";

const t = (provider: Translation["provider"], dsl?: typeof FIN): Translation => ({ provider, model: "m", dsl, error: dsl ? undefined : "down", ms: 1 });

describe("tally", () => {
  it("agrees when every valid translation is identical", () => {
    expect(tally([t("claude", FIN), t("gptoss", FIN), t("qwen", FIN)]).agreed).toBe(true);
    expect(tally([t("claude", FIN), t("gptoss"), t("qwen", FIN)]).agreed).toBe(true);
  });

  it("abstains on any disagreement", () => {
    const wrong = { ...FIN, knockOut: { ...FIN.knockOut!, observedOn: "final_only" as const } };
    const result = tally([t("claude", FIN), t("gptoss", wrong), t("qwen", FIN)]);
    expect(result.agreed).toBe(false);
    expect(result.reason).toMatch(/disagree/);
    expect(tally([t("claude", FIN), t("qwen", KIRC)]).agreed).toBe(false);
  });

  it("abstains below quorum", () => {
    expect(tally([t("claude", FIN), t("gptoss"), t("qwen")]).agreed).toBe(false);
  });
});
