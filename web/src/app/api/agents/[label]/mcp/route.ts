import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { SKILLS, agentOf, json, loadFeedFrom, runSkill, type SkillId } from "@/lib/agent/data";

type Context = { params: Promise<{ label: string }> };

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) }],
});

async function handle(request: Request, { params }: Context) {
  const { label } = await params;
  const origin = new URL(request.url).origin;
  const feed = await loadFeedFrom(origin);
  try {
    agentOf(feed, label);
  } catch (error) {
    return json({ error: (error as Error).message }, { status: 404 });
  }
  const server = new McpServer({ name: `${label}.spear.eth`, version: "1.1.0" }, { instructions: `Read-only view of the S.P.E.A.R. agent ${feed.agents[label].ens}: its ENS mandate and status, its bids and its fair values. Data comes from Sepolia and from the run log; nothing here can sign or send a transaction.` });
  for (const skill of SKILLS) {
    const inputSchema: Record<string, z.ZodType> = skill.id === "get_fair_value" ? { product: z.enum(Object.keys(feed.products) as [string, ...string[]]).optional().describe("Product key; all products when omitted") } : {};
    server.registerTool(
      skill.id,
      { title: skill.name, description: skill.description, inputSchema, annotations: { readOnlyHint: true, openWorldHint: false } },
      async (args: { product?: string }) => {
        try {
          return text(await runSkill(feed, label, skill.id as SkillId, args?.product));
        } catch (error) {
          return { ...text({ error: (error as Error).message }), isError: true };
        }
      },
    );
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}

export { handle as GET, handle as POST, handle as DELETE };
