import { gatewayFetch } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api GET /pipeline (deal pipeline read model). Meneruskan identitas
// user via header x-user-id agar backend menerapkan row-level scope (AM → deal
// sendiri, HoD → cabang, admin → semua). resolveScope di backend yg memfilter.
// Gerbang menu Pipeline dulu: scope backend cuma membatasi BARIS, bukan siapa yang
// boleh membuka menu — tanpa ini user yang ditolak halaman /pipeline tetap bisa
// membaca deal cakupannya lewat curl.
export async function GET() {
  const g = await requireFeature("/pipeline", "view");
  if (!g.ok) return g.res;
  try {
    const res = await gatewayFetch(`/pipeline`, { headers: { "x-user-id": g.me.id } });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
