import { gatewayFetch, relay } from "@/lib/gateway";
import { actorName, requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const idAman = (v: string) => (/^\d{1,18}$/.test(v) ? v : null);

// Koreksi manual isian sertifikat (SN diganti → dicocokkan ulang di apps/api).
export async function PATCH(req: Request, ctx: Ctx) {
  const guard = await requireFeature("/maintenance", "edit");
  if (!guard.ok) return guard.res;
  const id = idAman((await ctx.params).id);
  if (!id) return Response.json({ error: "id tidak valid" }, { status: 400 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const pilih = ["nomor", "tanggal", "berlaku_mulai", "berlaku_sampai", "sn", "faskes", "model"] as const;
  const isi: Record<string, unknown> = { oleh: actorName(guard.me) };
  for (const k of pilih) if (k in body) isi[k] = body[k];
  try {
    return relay(
      await gatewayFetch(`/kalibrasi-sertifikat/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(isi),
      }),
    );
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const guard = await requireFeature("/maintenance", "delete");
  if (!guard.ok) return guard.res;
  const id = idAman((await ctx.params).id);
  if (!id) return Response.json({ error: "id tidak valid" }, { status: 400 });
  try {
    return relay(await gatewayFetch(`/kalibrasi-sertifikat/${id}`, { method: "DELETE" }));
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
