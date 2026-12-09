import { gatewayFetch, relay } from "@/lib/gateway";
import { actorName, requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api POST /service-tickets/pesan-masuk/abaikan (tandai bukan komplain).
export async function POST(req: Request) {
  const guard = await requireFeature("/service-tickets", "edit");
  if (!guard.ok) return guard.res;
  let body: { wa_message_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  try {
    return await relay(
      await gatewayFetch("/service-tickets/pesan-masuk/abaikan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wa_message_id: typeof body.wa_message_id === "string" ? body.wa_message_id : undefined, by: actorName(guard.me) }),
      }),
    );
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
