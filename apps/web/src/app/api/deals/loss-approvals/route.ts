import { gatewayFetch } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api GET /deals/loss-approvals (daftar loss pending yg boleh
// diputus user ini). x-user-id → backend scope (HoD cabang / admin semua / AM kosong).
export async function GET() {
  // Gerbang menu Pipeline (satu-satunya pemakai rute ini) — batas per deal
  // (AM sendiri / HoD cabang / admin) tetap ditegakkan backend lewat x-user-id.
  const g = await requireFeature("/pipeline", "view");
  if (!g.ok) return g.res;
  const me = g.me;
  try {
    const res = await gatewayFetch(`/deals/loss-approvals`, { headers: { "x-user-id": me.id } });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
