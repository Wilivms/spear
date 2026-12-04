import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { PayoffDsl } from "./dsl.js";

export type Provider = "claude" | "gemini" | "groq";
export const PROVIDERS: Provider[] = ["claude", "gemini", "groq"];

const CALL_TIMEOUT_MS = 90_000;

export const MODELS: Record<Provider, string> = {
  claude: process.env.SPEAR_CLAUDE_MODEL ?? "claude-opus-5-5",
  gemini: process.env.SPEAR_GEMINI_MODEL ?? "gemini-3.8-flash",
  groq: process.env.SPEAR_GROQ_MODEL ?? "openai/gpt-oss-120b",
};

export const SYSTEM_PROMPT = `You translate the term sheet of a structured note into a formal payoff description (JSON). You never price the note and never give opinions; you only describe its redemption rule.

Semantics of the fields (all percentages are integers in basis points: 100% = 10000):
- denominationUsdc: denomination of one note in USDC.
- observationCount: number of observation dates, the last one being the maturity date.
- couponBps: coupon paid at maturity in every scenario, as a share of the denomination. 0 if none.
- protectionBps: share of the denomination repaid at maturity when no knock-in or knock-out event applies.
- participationBps: share of the rise of the underlying above its initial level added at maturity (gain = denomination x participation x max(0, Final/Initial - 1)). 0 if none.
- capBps: maximum of that gain as a share of the denomination, or null if uncapped.
- knockIn: null, or {barrierBps, strikeBps, observedOn}. If the level is AT OR BELOW barrier on an observed date AND Final is strictly below strike, the holder receives denomination x Final/Initial (plus the coupon) instead of protection and gain.
- knockOut: null, or {levelBps, rebateBps, observedOn}. If the level is AT OR ABOVE the knock-out level on an observed date, the holder receives denomination x (100% + rebate) (plus the coupon), whatever the final level.
- observedOn: "every_observation" if the event is checked on every observation date including the final one, "final_only" if only on the maturity date.

Read the term sheet literally. If a rule of the term sheet cannot be expressed with these fields, describe it as closely as possible; a separate onchain check will reject a wrong description.`;

const jsonSchema = () => {
  const schema = z.toJSONSchema(PayoffDsl) as Record<string, any>;
  delete schema.$schema;
  return schema;
};

export type Translation = { provider: Provider; model: string; dsl?: PayoffDsl; error?: string; ms: number };

async function claude(termSheet: string): Promise<unknown> {
  const client = new Anthropic({ timeout: CALL_TIMEOUT_MS, maxRetries: 1 });
  const response = await client.messages.parse({
    model: MODELS.claude,
    max_tokens: 16_000,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: termSheet }],
    output_config: { format: zodOutputFormat(PayoffDsl) },
  });
  if (response.stop_reason === "refusal") throw new Error("refusal");
  return response.parsed_output;
}

async function gemini(termSheet: string): Promise<unknown> {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: termSheet }] }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: jsonSchema(), temperature: 0 },
    }),
  });
  const body: any = await response.json();
  if (!response.ok) throw new Error(`gemini ${response.status}: ${body?.error?.message ?? "error"}`);
  return JSON.parse(body.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "null");
}

async function groq(termSheet: string): Promise<unknown> {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY ?? ""}` },
    body: JSON.stringify({
      model: MODELS.groq,
      temperature: 0,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: termSheet },
      ],
      response_format: { type: "json_schema", json_schema: { name: "payoff_dsl", schema: jsonSchema(), strict: true } },
    }),
  });
  const body: any = await response.json();
  if (!response.ok) throw new Error(`groq ${response.status}: ${body?.error?.message ?? "error"}`);
  return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
}

const CALLS: Record<Provider, (termSheet: string) => Promise<unknown>> = { claude, gemini, groq };

async function withRetry<T>(call: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const transient = error instanceof Error && /\b(429|500|502|503|504)\b/.test(error.message);
      if (!transient || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
    }
  }
}

export async function translate(provider: Provider, termSheet: string): Promise<Translation> {
  const started = Date.now();
  try {
    const parsed = PayoffDsl.safeParse(await withRetry(() => CALLS[provider](termSheet)));
    if (!parsed.success) return { provider, model: MODELS[provider], error: `invalid DSL: ${parsed.error.issues[0]?.message}`, ms: Date.now() - started };
    return { provider, model: MODELS[provider], dsl: parsed.data, ms: Date.now() - started };
  } catch (error) {
    return { provider, model: MODELS[provider], error: error instanceof Error ? error.message : String(error), ms: Date.now() - started };
  }
}
