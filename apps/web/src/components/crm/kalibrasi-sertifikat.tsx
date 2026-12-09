"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirm } from "@/components/ui/use-confirm";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Sertifikat {
  id: string;
  nomor: string | null;
  tanggal: string | null;
  berlaku_mulai: string | null;
  berlaku_sampai: string | null;
  sn: string | null;
  kso_asset_id: string | null;
  installation_unit_id: string | null;
  faskes: string | null;
  kategori: string | null;
  model: string | null;
  perlu_cek: boolean;
  catatan_cocok: string | null;
  nama_asli: string;
  diunggah_oleh: string | null;
  created_at: string;
}

const tgl = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "—";

// Status masa berlaku relatif hari ini (≤30 hari = segera habis).
function statusBerlaku(s: Sertifikat): { label: string; tone: "secondary" | "outline" | "destructive" | "default" } {
  if (!s.berlaku_sampai) return { label: "tanpa masa berlaku", tone: "outline" };
  const sisa = Math.floor((new Date(`${s.berlaku_sampai}T00:00:00`).getTime() - Date.now()) / 86_400_000);
  if (sisa < 0) return { label: "kedaluwarsa", tone: "destructive" };
  if (sisa <= 30) return { label: `habis ${sisa} hari lagi`, tone: "default" };
  return { label: "berlaku", tone: "secondary" };
}

// Tab Sertifikat Kalibrasi (issue #2566): unggah PDF sertifikat → diurai server tanpa LLM →
// SN dicocokkan ke Populasi Alat/Instalasi. Yang tak cocok ditandai "perlu cek" dan bisa dikoreksi.
export function KalibrasiSertifikat() {
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<Sertifikat[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasil, setHasil] = useState<{ nama: string; ok: boolean; pesan: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [ubah, setUbah] = useState<Sertifikat | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [versi, setVersi] = useState(0);
  const muat = useCallback(() => setVersi((v) => v + 1), []);

  useEffect(() => {
    let batal = false;
    fetch("/api/kalibrasi-sertifikat", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? "gagal memuat sertifikat");
        return d as { rows?: Sertifikat[] };
      })
      .then((d) => {
        if (batal) return;
        setError(null);
        setRows(d.rows ?? []);
      })
      .catch((e) => {
        if (batal) return;
        setError(String(e instanceof Error ? e.message : e));
        setRows([]);
      });
    return () => {
      batal = true;
    };
  }, [versi]);

  async function unggah(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    const out: { nama: string; ok: boolean; pesan: string }[] = [];
    // Berurutan: tiap PDF diurai services/ai; paralel tak mempercepat dan menyulitkan pesan galat.
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.set("file", f, f.name);
      try {
        const r = await fetch("/api/kalibrasi-sertifikat", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) out.push({ nama: f.name, ok: false, pesan: d.error ?? "gagal" });
        else out.push({ nama: f.name, ok: true, pesan: d.perlu_cek ? `tersimpan — perlu cek: ${d.catatan_cocok ?? ""}` : `tersimpan — ${d.model ?? ""} SN ${d.sn ?? ""}` });
      } catch {
        out.push({ nama: f.name, ok: false, pesan: "server tak terjangkau" });
      }
    }
    setHasil(out);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
    muat();
  }

  function hapus(s: Sertifikat) {
    confirm(
      { title: "Hapus sertifikat ini?", description: `${s.nomor ?? s.nama_asli} — berkas PDF ikut dihapus.`, confirmLabel: "Hapus", destructive: true },
      () => {
        void fetch(`/api/kalibrasi-sertifikat/${s.id}`, { method: "DELETE" }).then(() => muat());
      },
    );
  }

  const columns: DataColumn<Sertifikat>[] = [
    { id: "nomor", header: "No. sertifikat", sortable: true, accessor: (s) => s.nomor ?? "", cell: (s) => <span className="font-medium whitespace-nowrap">{s.nomor ?? "—"}</span> },
    {
      id: "alat",
      header: "Alat",
      sortable: true,
      accessor: (s) => `${s.model ?? ""} ${s.sn ?? ""}`,
      className: "min-w-48 max-w-72 whitespace-normal",
      cell: (s) => (
        <div>
          <div className="line-clamp-2">{s.model ?? "—"}</div>
          <div className="text-muted-foreground text-xs">SN {s.sn ?? "—"}{s.kategori ? ` · ${s.kategori}` : ""}</div>
        </div>
      ),
    },
    { id: "faskes", header: "Faskes", sortable: true, accessor: (s) => s.faskes ?? "", className: "min-w-44 max-w-64 whitespace-normal", cell: (s) => <span className="line-clamp-2">{s.faskes ?? "—"}</span> },
    { id: "tanggal", header: "Tgl sertifikat", sortable: true, accessor: (s) => s.tanggal ?? "", cell: (s) => <span className="whitespace-nowrap">{tgl(s.tanggal)}</span> },
    {
      id: "berlaku",
      header: "Berlaku s/d",
      sortable: true,
      accessor: (s) => s.berlaku_sampai ?? "",
      cell: (s) => {
        const st = statusBerlaku(s);
        return (
          <div className="whitespace-nowrap">
            <div>{tgl(s.berlaku_sampai)}</div>
            <Badge variant={st.tone}>{st.label}</Badge>
          </div>
        );
      },
    },
    {
      id: "cek",
      header: "Cocok data alat",
      sortable: true,
      accessor: (s) => (s.perlu_cek ? "perlu cek" : "cocok"),
      className: "min-w-40 max-w-64 whitespace-normal",
      cell: (s) =>
        s.perlu_cek ? (
          <div>
            <Badge variant="outline" className="border-amber-500 text-amber-700">perlu cek</Badge>
            {s.catatan_cocok && <div className="text-muted-foreground mt-1 line-clamp-2 text-xs">{s.catatan_cocok}</div>}
          </div>
        ) : (
          <Badge variant="secondary">{s.kso_asset_id ? "Populasi Alat" : "Instalasi"}</Badge>
        ),
    },
    {
      id: "aksi",
      header: "Aksi",
      align: "right",
      className: "min-w-52",
      cell: (s) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="outline" render={<a href={`/api/kalibrasi-sertifikat/${s.id}/berkas`} target="_blank" rel="noreferrer" />} nativeButton={false}>
            PDF
          </Button>
          <Button size="sm" variant="outline" onClick={() => setUbah(s)}>Ubah</Button>
          <Button size="sm" variant="outline" onClick={() => hapus(s)}>Hapus</Button>
        </div>
      ),
    },
  ];

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Unggah sertifikat</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <p className="text-muted-foreground">
            PDF sertifikat maintenance/kalibrasi (boleh beberapa sekaligus). Nomor, tanggal, masa berlaku, dan SN dibaca
            otomatis dari teks PDF — tanpa AI. SN dicocokkan ke Populasi Alat / Instalasi; yang tak cocok ditandai
            &quot;perlu cek&quot;. PDF hasil scan (tanpa teks) belum bisa dibaca.
          </p>
          <div>
            <input ref={inputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => void unggah(e.target.files)} />
            <Button size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
              <FileUp /> {busy ? "Membaca…" : "Pilih PDF"}
            </Button>
          </div>
          {hasil.length > 0 && (
            <ul className="grid gap-1">
              {hasil.map((h, i) => (
                <li key={i} className={h.ok ? "" : "text-destructive"}>
                  <span className="font-medium">{h.nama}</span> — {h.pesan}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Sertifikat kalibrasi</CardTitle>
        </CardHeader>
        <CardContent>
          {error && <p className="text-destructive mb-3 text-sm">{error}</p>}
          {rows === null ? (
            <p className="text-muted-foreground text-sm">Memuat…</p>
          ) : (
            <DataTable
              columns={columns}
              data={rows}
              getKey={(s) => s.id}
              searchPlaceholder="Cari nomor / alat / SN / faskes…"
              pageSize={10}
              empty="Belum ada sertifikat. Unggah PDF di atas."
              initialSort={{ id: "berlaku", dir: "asc" }}
            />
          )}
        </CardContent>
      </Card>
      <UbahDialog key={ubah?.id ?? "kosong"} s={ubah} onClose={() => setUbah(null)} onDone={() => { setUbah(null); muat(); }} />
      {dialog}
    </div>
  );
}

function UbahDialog({ s, onClose, onDone }: { s: Sertifikat | null; onClose: () => void; onDone: () => void }) {
  // Isian di-reset lewat `key` per sertifikat (dipasang induk), bukan efek.
  const [f, setF] = useState({
    nomor: s?.nomor ?? "",
    sn: s?.sn ?? "",
    tanggal: s?.tanggal ?? "",
    berlaku_mulai: s?.berlaku_mulai ?? "",
    berlaku_sampai: s?.berlaku_sampai ?? "",
    faskes: s?.faskes ?? "",
    model: s?.model ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!s) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/kalibrasi-sertifikat/${s.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(f),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "gagal menyimpan");
      onDone();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof typeof f, label: string, type = "text") => (
    <div className="grid gap-1.5">
      <Label htmlFor={`ks-${k}`}>{label}</Label>
      <Input id={`ks-${k}`} type={type} value={f[k]} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} />
    </div>
  );

  return (
    <Dialog open={s != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Koreksi sertifikat</DialogTitle>
          <DialogDescription>{s?.nama_asli}{s?.catatan_cocok ? ` — ${s.catatan_cocok}` : ""}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="contents">
          <DialogBody className="grid gap-3 sm:grid-cols-2">
            {field("nomor", "No. sertifikat")}
            {field("sn", "Serial number")}
            {field("tanggal", "Tgl sertifikat", "date")}
            <div />
            {field("berlaku_mulai", "Berlaku mulai", "date")}
            {field("berlaku_sampai", "Berlaku sampai", "date")}
            {field("faskes", "Faskes (bila SN tak cocok)")}
            {field("model", "Alat (bila SN tak cocok)")}
            <p className="text-muted-foreground text-xs sm:col-span-2">
              SN yang cocok ke Populasi Alat/Instalasi otomatis mengisi faskes & alat dari data alat.
            </p>
            {error && <p className="text-destructive text-sm sm:col-span-2">{error}</p>}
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
