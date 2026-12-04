import { agentCard, json, loadFeedFrom } from "@/lib/agent/data";

export async function GET(request: Request, { params }: { params: Promise<{ label: string }> }) {
  const { label } = await params;
  const origin = new URL(request.url).origin;
  try {
    return json(await agentCard(await loadFeedFrom(origin), label, origin));
  } catch (error) {
    return json({ error: (error as Error).message }, { status: 404 });
  }
}
