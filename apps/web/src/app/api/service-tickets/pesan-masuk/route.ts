import { gatewayFetch, relay } from "@/lib/gateway";
import { requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api GET /service-tickets/pesan-masuk (pesan WA grup customer +
// grup tambahan yang belum jadi tiket, issue #2566).
export async function GET(req: Request) {
  const guard = await requireFeature("/service-tickets");
  if (!guard.ok) return guard.res;
  const hari = new URL(req.url).searchParams.get("hari");
  try {
    return await relay(await gatewayFetch(`/service-tickets/pesan-masuk${hari ? `?hari=${encodeURIComponent(hari)}` : ""}`));
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
