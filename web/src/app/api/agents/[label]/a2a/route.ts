import { SKILLS, agentCard, agentOf, json, loadFeedFrom, runSkill, type SkillId } from "@/lib/agent/data";
import type { Feed } from "@/lib/feed";

type Part = { kind: string; text?: string; data?: Record<string, unknown> };
type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: { message?: { messageId?: string; contextId?: string; parts?: Part[] } } };

const rpcError = (id: RpcRequest["id"], code: number, message: string) => json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

const KEYWORDS: [SkillId, RegExp][] = [
  ["get_fair_value", /fair|value|price|valuation/i],
  ["get_past_bids", /\bbids?\b|auction|history|past/i],
  ["get_mandate", /mandate|cap|risk|limit|allowed/i],
  ["get_status", /status|last|doing|decision/i],
];

function intent(feed: Feed, parts: Part[]) {
  const data = parts.find((p) => p.kind === "data")?.data as { skill?: string; product?: string } | undefined;
  const words = parts.filter((p) => p.kind === "text").map((p) => String(p.text)).join(" ");
  const skill = (SKILLS.find((s) => s.id === data?.skill)?.id ?? KEYWORDS.find(([, re]) => re.test(words))?.[0]) as SkillId | undefined;
  const lower = words.toLowerCase();
  const mentions = (key: string, name: string) => new RegExp(`\\b${key}\\b`).test(lower) || name.toLowerCase().split(/[\s-]+/).some((w) => w.length > 4 && lower.includes(w));
  const product = data?.product ?? Object.values(feed.products).find((p) => mentions(p.key, p.name))?.key;
  return { skill, product };
}

function summary(skill: SkillId, result: any): string {
  if (skill === "get_mandate") {
    const m = result.mandate;
    return m ? `${result.name} may commit up to ${m.maxNotionalUsdcPerProduct.toLocaleString("en-US")} USDC per product, risk class ${m.maxRiskClass} or below, until ${m.expiresAt}. Read from the spear.mandate record in ENS.` : `${result.name} has no mandate in ENS.`;
  }
  if (skill === "get_status") return result.status ? `Last status of ${result.name}, read from ENS: ${result.status}` : `${result.name} has not published a status yet.`;
  if (skill === "get_past_bids") return `${result.name}: ${result.acceptedByHooks.length} bid(s) accepted by the validation hooks, ${result.attemptsInRunLog.length} attempt(s) in the run log.`;
  return result.values.map((v: any) => (v.fairValueUsdcPerNote === null ? `${v.name}: not priced` : `${v.name}: fair value ${v.fairValueUsdcPerNote.toFixed(2)} USDC/note`)).join("; ");
}

export async function POST(request: Request, { params }: { params: Promise<{ label: string }> }) {
  const { label } = await params;
  const origin = new URL(request.url).origin;
  let body: RpcRequest;
  try {
    body = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error");
  }
  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") return rpcError(body.id, -32600, "Invalid Request");
  const feed = await loadFeedFrom(origin);
  try {
    agentOf(feed, label);
  } catch (error) {
    return rpcError(body.id, -32602, (error as Error).message);
  }
  if (body.method === "agent/getAuthenticatedExtendedCard") return json({ jsonrpc: "2.0", id: body.id, result: await agentCard(feed, label, origin) });
  if (body.method !== "message/send") return rpcError(body.id, -32601, `Method not found: ${body.method}. This agent supports message/send.`);
  const message = body.params?.message;
  if (!message?.parts?.length) return rpcError(body.id, -32602, "params.message.parts is required");

  const { skill, product } = intent(feed, message.parts);
  const contextId = message.contextId ?? crypto.randomUUID();
  const reply = (parts: Part[]) => json({ jsonrpc: "2.0", id: body.id, result: { kind: "message", role: "agent", messageId: crypto.randomUUID(), contextId, parts } });
  if (!skill) {
    return reply([{ kind: "text", text: `I am ${feed.agents[label].ens}. Ask me about my mandate, my status, my past bids or my fair values, or send a data part {"skill": one of ${SKILLS.map((s) => s.id).join(", ")}}.` }]);
  }
  try {
    const result = await runSkill(feed, label, skill, product);
    return reply([
      { kind: "text", text: summary(skill, result) },
      { kind: "data", data: { skill, ...result } as Record<string, unknown> },
    ]);
  } catch (error) {
    return rpcError(body.id, -32603, (error as Error).message);
  }
}

export async function GET(request: Request, context: { params: Promise<{ label: string }> }) {
  const { label } = await context.params;
  return Response.redirect(new URL(`/agents/${label}/.well-known/agent-card.json`, request.url), 307);
}
