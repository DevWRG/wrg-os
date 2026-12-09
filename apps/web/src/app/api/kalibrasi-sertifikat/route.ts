import { gatewayFetch, relay } from "@/lib/gateway";
import { actorName, requireFeature } from "@/lib/feature-guard";

export const dynamic = "force-dynamic";

// Gateway → apps/api /kalibrasi-sertifikat (menu PM & Kalibrasi, issue #2566).
export async function GET() {
  const guard = await requireFeature("/maintenance");
  if (!guard.ok) return guard.res;
  try {
    return relay(await gatewayFetch("/kalibrasi-sertifikat"));
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}

// Unggah satu PDF sertifikat. FormData dibangun ulang (boundary milik body lama); `oleh` dari sesi.
export async function POST(req: Request) {
  const guard = await requireFeature("/maintenance", "create");
  if (!guard.ok) return guard.res;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "invalid multipart body" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "file wajib diisi" }, { status: 400 });
  const fd = new FormData();
  fd.set("file", file, file.name);
  fd.set("oleh", actorName(guard.me));
  try {
    return relay(await gatewayFetch("/kalibrasi-sertifikat", { method: "POST", body: fd }));
  } catch {
    return Response.json({ error: "backend unreachable" }, { status: 502 });
  }
}
