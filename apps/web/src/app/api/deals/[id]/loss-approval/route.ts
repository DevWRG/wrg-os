import { gatewayFetch, relay } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api PATCH /deals/:id/loss-approval (putus loss pending). x-user-id
// → backend guard (hanya HoD/admin). Body: { decision: "approved"|"rejected", note? }.
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  // Gerbang menu Pipeline (satu-satunya pemakai rute ini) — batas per deal
  // (AM sendiri / HoD cabang / admin) tetap ditegakkan backend lewat x-user-id.
  const g = await requireFeature("/pipeline", "view");
  if (!g.ok) return g.res;
  const me = g.me;
  const { id } = await ctx.params;
  const body = await req.text();
  try {
    const res = await gatewayFetch(`/deals/${encodeURIComponent(id)}/loss-approval`, {
      method: "PATCH",
      headers: { "x-user-id": me.id, "content-type": "application/json" },
      body,
    });
    // relay() → status & body backend diteruskan apa adanya. `res.json()` polos
    // bakal throw kalau backend balas non-JSON (mis. 404 teks Hono) dan menyamar
    // jadi "backend unreachable" 502 — menyesatkan saat menelusuri kegagalan.
    return await relay(res);
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
