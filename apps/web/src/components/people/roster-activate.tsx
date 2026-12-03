"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Sama dengan ROSTER_ROLES di apps/api/src/repo/employee-spine.ts (API memvalidasi ulang).
const ROSTER_ROLES = [
  "AM", "Admin", "Accounting", "Finance", "GA", "HOD", "HRD", "Logistik",
  "Operasional", "Purchasing", "Supply Chain", "Teknisi", "Direktur",
] as const;

export interface RosterInfo { am_id: string; panggilan: string | null; role: string; aktif: boolean }

// Tebakan awal role bot dari jabatan/departemen. Admin tetap memilih sendiri.
function tebakRole(jabatan: string | null, dept: string | null): string {
  const j = (jabatan ?? "").toLowerCase();
  if (/\bhod\b|head of/.test(j)) return "HOD";
  if (/teknisi|engineer/.test(j)) return "Teknisi";
  if (/account manager|\bam\b|sales(?! admin)/.test(j) && !/admin/.test(j)) return "AM";
  if (/kirim|tagih|kurir|driver/.test(j)) return "Operasional";
  if (/admin/.test(j)) return dept === "supplychain" ? "Supply Chain" : "Admin";
  const byDept: Record<string, string> = {
    supplychain: "Supply Chain", finance: "Finance", acctax: "Accounting", ga: "GA",
    aftersales: "Teknisi", kirimtagih: "Operasional", sales: "AM", hrd: "HRD",
  };
  return (dept && byDept[dept]) || "";
}

export function RosterActivate({ employeeId, nama, panggilan, whatsapp, jabatan, dept, roster, onActivated }: {
  employeeId: string; nama: string; panggilan: string | null; whatsapp: string | null;
  jabatan: string | null; dept: string | null; roster: RosterInfo | null; onActivated: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ panggilan: panggilan ?? "", wa_number: whatsapp ?? "", role: tebakRole(jabatan, dept), wajib_plan_report: true });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  if (roster) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-400/40 bg-emerald-50 px-3 py-2 text-sm dark:bg-emerald-950/30">
        <Badge variant="outline" className="text-emerald-700 dark:text-emerald-400">Roster bot WA</Badge>
        <span>am_id <b>{roster.am_id}</b> · panggilan <b>{roster.panggilan ?? "—"}</b> · role <b>{roster.role}</b></span>
        {!roster.aktif && <span className="font-medium text-amber-700">nonaktif — pesan #PLAN/#REPORT-nya tetap diabaikan (aktifkan di /users)</span>}
        {msg && <span className="text-emerald-700 dark:text-emerald-400">{msg}</span>}
      </div>
    );
  }

  const submit = async () => {
    setSaving(true); setErr(null);
    try {
      const r = await fetch(`/api/employee-spine/employees/${employeeId}/roster`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...f, panggilan: f.panggilan.trim(), wa_number: f.wa_number.trim() || null }),
      });
      const j = (await r.json()) as { am_id?: string; linked?: boolean; aktif?: boolean; error?: string };
      if (!r.ok) { setErr(String(j.error ?? `HTTP ${r.status}`)); return; }
      setMsg(j.linked
        ? `Nomor WA ini sudah terdaftar (am_id ${j.am_id}) — profil ditautkan ke data itu${j.aktif ? "" : ", tapi statusnya nonaktif"}.`
        : `Terdaftar di roster bot (am_id ${j.am_id}).`);
      setOpen(false);
      await onActivated();
    } catch { setErr("Gagal menyimpan (backend tak terjangkau)"); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-3 rounded-md border border-amber-400/50 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/30">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-amber-800 dark:text-amber-300">
          ⚠️ <b>{nama}</b> belum dikenali bot WA — #PLAN, #REPORT, plan visit &amp; report visit darinya akan diabaikan tanpa balasan.
        </span>
        {!open && <Button size="sm" className="ml-auto" onClick={() => { setOpen(true); setErr(null); }}>Aktifkan ke Roster</Button>}
      </div>
      {open && (
        <div className="space-y-3">
          {err && <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">{err}</div>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1">
              <span className="text-muted-foreground text-xs">Panggilan * (nama yang ditulis setelah #plan)</span>
              <Input value={f.panggilan} onChange={(e) => setF({ ...f, panggilan: e.target.value })} className="h-8 bg-background" placeholder="mis. Rina" />
            </label>
            <label className="grid gap-1">
              <span className="text-muted-foreground text-xs">No. WhatsApp</span>
              <Input value={f.wa_number} onChange={(e) => setF({ ...f, wa_number: e.target.value })} className="h-8 bg-background" placeholder="08… / 62…" />
            </label>
            <label className="grid gap-1">
              <span className="text-muted-foreground text-xs">Role bot * (AM = plan/report visit)</span>
              <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="border-input bg-background h-8 rounded-md border px-2 text-sm">
                <option value="">— pilih —</option>
                {ROSTER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 self-end pb-1.5">
              <input type="checkbox" checked={f.wajib_plan_report} onChange={(e) => setF({ ...f, wajib_plan_report: e.target.checked })} />
              <span>Wajib plan/report (dapat pengingat)</span>
            </label>
          </div>
          <p className="text-muted-foreground text-xs">
            Di grup WA bot tak bisa membaca nomor pengirim, jadi ia mengenali orang dari nama setelah #plan atau nama tampilan WA. Pastikan panggilan sama dengan yang biasa ditulis.
          </p>
          <div className="flex gap-2">
            <Button size="sm" disabled={saving || !f.panggilan.trim() || !f.role} onClick={() => void submit()}>{saving ? "Menyimpan…" : "Aktifkan"}</Button>
            <Button size="sm" variant="outline" className="bg-background" onClick={() => setOpen(false)}>Batal</Button>
          </div>
        </div>
      )}
    </div>
  );
}
