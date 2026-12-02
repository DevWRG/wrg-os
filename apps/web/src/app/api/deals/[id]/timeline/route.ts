import { gatewayFetch } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api GET /deals/:id/timeline (riwayat spt_state_log). x-user-id →
// backend read-guard (deal harus dalam scope user).
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  // Gerbang menu Pipeline (satu-satunya pemakai rute ini) — batas per deal
  // (AM sendiri / HoD cabang / admin) tetap ditegakkan backend lewat x-user-id.
  const g = await requireFeature("/pipeline", "view");
  if (!g.ok) return g.res;
  const me = g.me;
  const { id } = await ctx.params;
  try {
    const res = await gatewayFetch(`/deals/${encodeURIComponent(id)}/timeline`, { headers: { "x-user-id": me.id } });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
