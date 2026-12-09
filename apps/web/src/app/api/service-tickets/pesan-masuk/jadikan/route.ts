import { gatewayFetch, relay } from "@/lib/gateway";
import { actorName, requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api POST /service-tickets/pesan-masuk/jadikan (pesan WA → tiket manual).
export async function POST(req: Request) {
  const guard = await requireFeature("/service-tickets", "create");
  if (!guard.ok) return guard.res;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  try {
    return await relay(
      await gatewayFetch("/service-tickets/pesan-masuk/jadikan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          wa_message_id: body.wa_message_id,
          complaint_text: body.complaint_text,
          customer_id: body.customer_id ?? null,
          severity: body.severity,
          teknisi_id: body.teknisi_id,
          by: actorName(guard.me),
        }),
      }),
    );
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
