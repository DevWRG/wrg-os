import { gatewayFetch } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api POST /installations/:id/serial-number (isi SN sesudah unit dibuat; wajib sebelum BAST).
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("/installations", "edit");
  if (!guard.ok) return guard.res;
  const { id } = await ctx.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  try {
    const res = await gatewayFetch(`/installations/${encodeURIComponent(id)}/serial-number`, {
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
