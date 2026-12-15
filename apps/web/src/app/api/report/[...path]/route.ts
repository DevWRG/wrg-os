import { gatewayFetch } from "@/lib/gateway";
import { safeSubpath, badSubpath } from "@/lib/safe-subpath";
import { sessionUser } from "@/lib/admin-guard";

export const dynamic = "force-dynamic";

// Sub-path yang dilayani route khusus bergerbang (mis. api/report/disiplin-am,
// izin `disiplin-am`). Route khusus Next menang atas catch-all, tapi daftar ini
// menutup varian path yang tak persis sama (mis. /disiplin-am/…).
const TERTUTUP = ["disiplin-am"];

// Gateway catch-all → apps/api GET /report/* (summary, per-orang, per-hod,
// daily-trend, drilldown, reminders-pending, range-default). Query diteruskan.
// x-user-id ikut diteruskan supaya endpoint yang ber-scope row-level
// (/report/calendar & /report/calendar/day: AM = kalendernya sendiri, HoD =
// cabang timnya) bisa membatasi data. Endpoint lain mengabaikan header ini.
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const sub = safeSubpath(path);
  if (sub === null) return badSubpath();
  // Data bergerbang punya route sendiri; jangan sampai lolos lewat catch-all ini.
  if (TERTUTUP.some((p) => sub === p || sub.startsWith(`${p}/`))) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  const search = new URL(req.url).search;
  const me = await sessionUser();
  try {
    const res = await gatewayFetch(`/report/${sub}${search}`, me ? { headers: { "x-user-id": me.id } } : undefined);
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}

// POST → apps/api POST /report/* (mis. /report/reminders/push).
export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const sub = safeSubpath(path);
  if (sub === null) return badSubpath();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  try {
    const res = await gatewayFetch(`/report/${sub}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
