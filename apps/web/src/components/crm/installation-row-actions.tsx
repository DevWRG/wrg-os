"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Combobox } from "@/components/ui/combobox";


interface InstallationUnit {
  id: string;
  alat_name: string;
  status: string;
  po_number: string | null;
  product_id?: number | null;
  serial_number: string | null;
  bast_done: boolean;
}

interface StepDef {
  endpoint: string;
  buttonLabel: string;
  dialogTitle: string;
  field: string;
  fieldLabel: string;
  required: boolean;
  placeholder?: string;
  sourceFromAccurate?: boolean; // No. SJ dirujuk ke DO Accurate — server mencari "SJK 6142"/nomor lengkap
  sourceFromRoster?: boolean;   // Teknisi dipilih dari roster teknisi_capacity (F8), bukan diketik
}

const STEP_BY_STATUS: Record<string, StepDef> = {
  draft: {
    endpoint: "po-control",
    buttonLabel: "Tandai PO Control",
    dialogTitle: "Tandai PO Control selesai",
    field: "po_number",
    fieldLabel: "No. PO *",
    required: true,
  },
  po_control: {
    endpoint: "sj",
    buttonLabel: "Tandai SJ",
    dialogTitle: "Tandai SJ (Surat Jalan) selesai",
    field: "sj_number",
    fieldLabel: "No. SJ *",
    required: true,
    sourceFromAccurate: true,
  },
  sj: {
    endpoint: "assign-teknisi",
    buttonLabel: "Assign Teknisi",
    dialogTitle: "Assign teknisi",
    // Nilai yang dikirim kini teknisi_id (uuid roster), bukan nama. Nama
    // di-snapshot server-side di markTeknisiAssign.
    field: "teknisi_id",
    fieldLabel: "Teknisi *",
    required: true,
    sourceFromRoster: true,
  },
  teknisi_assign: {
    endpoint: "training",
    buttonLabel: "Training Selesai",
    dialogTitle: "Tandai training selesai",
    field: "training_notes",
    fieldLabel: "Catatan training",
    required: false,
    placeholder: "opsional",
  },
  training: {
    endpoint: "bast",
    buttonLabel: "Tandai BAST",
    dialogTitle: "Tandai BAST (lifecycle selesai)",
    field: "bast_number",
    fieldLabel: "No. BAST *",
    required: true,
  },
};

export function InstallationRowActions({ row }: { row: InstallationUnit }) {
  // SN boleh kosong saat unit dibuat; tombol Isi SN tampil sampai SN terisi
  // (server menolak BAST selama SN kosong).
  const perluSn = !row.serial_number && !row.bast_done;
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {perluSn && <IsiSnButton row={row} />}
      <StepButton row={row} />
    </div>
  );
}

function IsiSnButton({ row }: { row: InstallationUnit }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saran, setSaran] = useState<{ sn: string; customer?: string | null; kota?: string | null; sudah_terpakai?: boolean }[]>([]);

  useEffect(() => {
    if (!open || row.product_id == null) return;
    void fetch(`/api/installations/sn-options?product_id=${row.product_id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSaran(Array.isArray(d?.saran) ? d.saran : []))
      .catch(() => {});
  }, [open, row.product_id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/installations/${row.id}/serial-number`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serial_number: value.trim() }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error ?? "gagal menyimpan");
      setValue("");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setValue("");
          setError(null);
        }
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="outline" />}>Isi SN</DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Isi serial number</DialogTitle>
          <DialogDescription>{row.alat_name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="contents">
          <DialogBody className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`iu-sn-${row.id}`}>Serial number *</Label>
              <Input
                id={`iu-sn-${row.id}`}
                required
                list={`iu-sn-saran-${row.id}`}
                autoComplete="off"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={saran.length ? "ketik untuk mencari SN di Populasi Alat…" : undefined}
              />
              <datalist id={`iu-sn-saran-${row.id}`}>
                {saran.map((s) => (
                  <option
                    key={s.sn}
                    value={s.sn}
                    label={[s.customer, s.kota].filter(Boolean).join(" · ") + (s.sudah_terpakai ? " — sudah tercatat di Instalasi" : "")}
                  />
                ))}
              </datalist>
              <p className="text-muted-foreground text-xs">Wajib terisi sebelum BAST. Sesudah BAST, SN terkunci.</p>
            </div>
            {error && <p className="text-destructive text-sm">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</Button>
            <DialogClose render={<Button type="button" variant="outline" />}>Batal</DialogClose>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StepButton({ row }: { row: InstallationUnit }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teknisi, setTeknisi] = useState<{ id: string; nama: string }[]>([]);

  const step = STEP_BY_STATUS[row.status];

  // Roster teknisi utk langkah assign. Hanya yang AKTIF ditawarkan — menugaskan
  // teknisi nonaktif tersimpan wajar tapi orangnya sudah tak di roster, jadi
  // server pun menolaknya; menyaring di sini supaya tak sampai ke situ.
  useEffect(() => {
    if (!open || !step?.sourceFromRoster || teknisi.length > 0) return;
    void fetch("/api/teknisi-capacity", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) =>
        setTeknisi(
          (d?.teknisi ?? [])
            .filter((t: { aktif?: boolean }) => t.aktif !== false)
            .map((t: { id: string; nama: string }) => ({ id: String(t.id), nama: String(t.nama) })),
        ),
      )
      .catch(() => {});
  }, [open, step?.sourceFromRoster, teknisi.length]);

  if (!step) return <Badge variant="secondary">Selesai</Badge>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/installations/${row.id}/${step.endpoint}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ [step.field]: value.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error ?? "gagal menyimpan");
      setValue("");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          // No. PO bisa saja sudah diisi saat unit dibuat (create form) —
          // pre-fill biar user gak dipaksa ngetik ulang nilai yg udah ada,
          // "required" cuma efektif kalau memang belum ada.
          setValue(step.field === "po_number" ? (row.po_number ?? "") : "");
        } else {
          setValue("");
          setError(null);
        }
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        {step.buttonLabel} <ArrowRight />
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{step.dialogTitle}</DialogTitle>
          <DialogDescription>{row.alat_name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="contents">
          <DialogBody className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`iu-step-${row.id}`}>{step.fieldLabel}</Label>
              {step.sourceFromRoster ? (
                <>
                  <Combobox
                    id={`iu-step-${row.id}`}
                    value={value}
                    onChange={setValue}
                    options={teknisi.map((t) => ({ value: t.id, label: t.nama }))}
                    placeholder={teknisi.length === 0 ? "roster teknisi kosong — isi dulu di menu Readiness Board" : "pilih teknisi…"}
                    disabled={teknisi.length === 0}
                  />
                  {step.required && <input type="text" required value={value} onChange={() => {}} className="sr-only" tabIndex={-1} aria-hidden />}
                </>
              ) : (
                <>
                  <Input
                    id={`iu-step-${row.id}`}
                    required={step.required}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={step.sourceFromAccurate ? "mis. SJK 6142, atau nomor lengkap" : step.placeholder}
                  />
                  {step.sourceFromAccurate && (
                    <p className="text-muted-foreground text-xs">Dicari di Surat Jalan (DO) Accurate 90 hari terakhir; yang tersimpan nomor lengkapnya.</p>
                  )}
                </>
              )}
            </div>
            {step.endpoint === "bast" && !row.serial_number && (
              <p className="text-sm text-amber-700">Serial number unit ini belum diisi — isi lewat tombol Isi SN dulu, BAST akan ditolak.</p>
            )}
            {error && <p className="text-destructive text-sm">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</Button>
            <DialogClose render={<Button type="button" variant="outline" />}>Batal</DialogClose>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
