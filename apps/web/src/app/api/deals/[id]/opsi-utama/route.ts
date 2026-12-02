import { gatewayFetch } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api POST /deals/:id/opsi-utama (Multi-Opsi #1964). Identitas lewat x-user-id →
// write-guard backend sama dengan transisi stage (AM deal sendiri, HoD cabang, admin semua).
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  // Gerbang menu Pipeline (satu-satunya pemakai rute ini) — batas per deal
  // (AM sendiri / HoD cabang / admin) tetap ditegakkan backend lewat x-user-id.
  const g = await requireFeature("/pipeline", "view");
  if (!g.ok) return g.res;
  const me = g.me;
  const { id } = await ctx.params;
  const body = await req.text();
  try {
    const res = await gatewayFetch(`/deals/${encodeURIComponent(id)}/opsi-utama`, {
      method: "POST",
      headers: { "x-user-id": me.id, "content-type": "application/json" },
      body: body || "{}",
    });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
