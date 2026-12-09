import { gatewayFetch, relay } from "@/lib/gateway";
import { actorName, requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api /service-tickets/grup-sumber (grup kategori customer otomatis +
// grup tambahan yang dipilih di menu ini).
export async function GET() {
  const guard = await requireFeature("/service-tickets");
  if (!guard.ok) return guard.res;
  try {
    return await relay(await gatewayFetch("/service-tickets/grup-sumber"));
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const guard = await requireFeature("/service-tickets", "edit");
  if (!guard.ok) return guard.res;
  let body: { group_jid?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  try {
    return await relay(
      await gatewayFetch("/service-tickets/grup-sumber", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ group_jid: typeof body.group_jid === "string" ? body.group_jid : undefined, by: actorName(guard.me) }),
      }),
    );
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
