import { gatewayFetch, relay } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api DELETE /service-tickets/grup-sumber/:jid (lepas grup tambahan).
export async function DELETE(_req: Request, ctx: { params: Promise<{ jid: string }> }) {
  const guard = await requireFeature("/service-tickets", "edit");
  if (!guard.ok) return guard.res;
  const { jid } = await ctx.params;
  try {
    return await relay(await gatewayFetch(`/service-tickets/grup-sumber/${encodeURIComponent(jid)}`, { method: "DELETE" }));
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
