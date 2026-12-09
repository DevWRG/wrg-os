import { gatewayFetch, relay } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Lihat PDF sertifikat. Respons BINER — jangan lewat relay() untuk yang sukses.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("/maintenance");
  if (!guard.ok) return guard.res;
  const { id } = await ctx.params;
  if (!/^\d{1,18}$/.test(id)) return Response.json({ error: "id tidak valid" }, { status: 400 });
  try {
    const res = await gatewayFetch(`/kalibrasi-sertifikat/${id}/berkas`);
    if (!res.ok) return relay(res);
    return new Response(await res.arrayBuffer(), {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": res.headers.get("content-disposition") ?? "inline",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
