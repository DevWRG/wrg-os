import { gatewayFetch } from "@/lib/gateway";
import { sessionUser } from "@/lib/admin-guard";
import { canViewDisiplinAm } from "@/lib/disiplin-am-access";

export const dynamic = "force-dynamic";

// F178 — rekap disiplin Plan & Report per AM. Route khusus (bukan catch-all
// /api/report/[...path] yang tak bergerbang) supaya izin `disiplin-am` ditegakkan
// di server, bukan cuma tab yang disembunyikan.
export async function GET(req: Request) {
  const me = await sessionUser();
  if (!me) return Response.json({ error: "unauthenticated" }, { status: 401 });
  if (!canViewDisiplinAm(me)) return Response.json({ error: "forbidden — tak punya izin tab Disiplin AM" }, { status: 403 });
  const search = new URL(req.url).search;
  try {
    const res = await gatewayFetch(`/report/disiplin-am${search}`);
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
