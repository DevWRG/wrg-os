"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Image as ImageIcon, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CatalogPicker, type CatalogChoice } from "@/components/crm/catalog-picker";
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

interface GrupSumber {
  group_jid: string;
  group_name: string;
  asal: "customer" | "tambahan";
}

interface PesanMasuk {
  wa_message_id: string;
  group_jid: string;
  group_name: string;
  asal: "customer" | "tambahan";
  sender_name: string | null;
  body: string | null;
  message_type: string | null;
  ada_media: boolean;
  received_at: string;
}

export const SEVERITY_OPTIONS = [
  { value: "rendah", label: "Rendah" },
  { value: "sedang", label: "Sedang" },
  { value: "tinggi", label: "Tinggi" },
  { value: "kritis", label: "Kritis" },
];

const fmtWaktu = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export function useTeknisiAktif(open: boolean) {
  const [teknisi, setTeknisi] = useState<{ id: string; nama: string }[]>([]);
  useEffect(() => {
    if (!open || teknisi.length > 0) return;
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
  }, [open, teknisi.length]);
  return teknisi;
}

// Kotak masuk Service Ticket (issue #2566): pesan WA grup customer + grup tambahan
// yang belum jadi tiket. Admin memilih "Jadikan ticket" atau "Abaikan".
export function ServiceTicketInbox() {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [pesan, setPesan] = useState<PesanMasuk[] | null>(null);
  const [grup, setGrup] = useState<GrupSumber[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pilih, setPilih] = useState<PesanMasuk | null>(null);

  // Muat ulang = naikkan versi (fetch di efek, setState hanya di callback).
  const [versi, setVersi] = useState(0);
  const muat = useCallback(() => setVersi((v) => v + 1), []);

  useEffect(() => {
    let batal = false;
    fetch("/api/service-tickets/pesan-masuk", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? "gagal memuat pesan");
        return d as { pesan?: PesanMasuk[]; grup?: GrupSumber[] };
      })
      .then((d) => {
        if (batal) return;
        setError(null);
        setPesan(d.pesan ?? []);
        setGrup(d.grup ?? []);
      })
      .catch((e) => {
        if (batal) return;
        setError(String(e instanceof Error ? e.message : e));
        setPesan([]);
      });
    return () => {
      batal = true;
    };
  }, [versi]);

  function abaikan(p: PesanMasuk) {
    confirm(
      {
        title: "Abaikan pesan ini?",
        description: "Pesan ditandai bukan komplain dan tak muncul lagi di kotak masuk.",
        confirmLabel: "Abaikan",
      },
      () => void kirimAbaikan(p),
    );
  }

  async function kirimAbaikan(p: PesanMasuk) {
    const r = await fetch("/api/service-tickets/pesan-masuk/abaikan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wa_message_id: p.wa_message_id }),
    });
    if (r.ok) setPesan((xs) => (xs ?? []).filter((x) => x.wa_message_id !== p.wa_message_id));
  }

  const columns: DataColumn<PesanMasuk>[] = [
    { id: "waktu", header: "Waktu", sortable: true, accessor: (p) => p.received_at, cell: (p) => <span className="whitespace-nowrap">{fmtWaktu(p.received_at)}</span> },
    {
      id: "grup",
      header: "Grup",
      sortable: true,
      accessor: (p) => p.group_name,
      className: "min-w-44 max-w-64 whitespace-normal",
      cell: (p) => (
        <div>
          <div className="line-clamp-2 font-medium">{p.group_name}</div>
          <div className="text-muted-foreground text-xs">{p.sender_name ?? "—"}</div>
        </div>
      ),
    },
    {
      id: "pesan",
      header: "Pesan",
      accessor: (p) => p.body ?? "",
      className: "min-w-56 max-w-96 whitespace-normal",
      cell: (p) => (
        <div className="flex items-start gap-1.5">
          {p.ada_media && <ImageIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-label="ada lampiran" />}
          <span className="line-clamp-3">{p.body || <span className="text-muted-foreground italic">(lampiran tanpa teks)</span>}</span>
        </div>
      ),
    },
    {
      id: "aksi",
      header: "Aksi",
      align: "right",
      className: "min-w-52",
      cell: (p) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" onClick={() => setPilih(p)}>Jadikan ticket</Button>
          <Button size="sm" variant="outline" onClick={() => abaikan(p)}>Abaikan</Button>
        </div>
      ),
    },
  ];

  return (
    <div className="grid gap-4">
      <GrupSumberCard grup={grup} onChange={muat} />
      <Card>
        <CardHeader>
          <CardTitle>Pesan masuk (14 hari terakhir)</CardTitle>
        </CardHeader>
        <CardContent>
          {error && <p className="text-destructive mb-3 text-sm">{error}</p>}
          {pesan === null ? (
            <p className="text-muted-foreground text-sm">Memuat…</p>
          ) : (
            <DataTable
              columns={columns}
              data={pesan}
              getKey={(p) => p.wa_message_id}
              searchPlaceholder="Cari grup / pengirim / isi pesan…"
              pageSize={10}
              empty="Tak ada pesan baru dari grup sumber."
              initialSort={{ id: "waktu", dir: "desc" }}
            />
          )}
        </CardContent>
      </Card>
      <JadikanTicketDialog
        key={pilih?.wa_message_id ?? "kosong"}
        pesan={pilih}
        onClose={() => setPilih(null)}
        onDone={(id) => {
          setPesan((xs) => (xs ?? []).filter((x) => x.wa_message_id !== id));
          setPilih(null);
          router.refresh();
        }}
      />
      {dialog}
    </div>
  );
}

function GrupSumberCard({ grup, onChange }: { grup: GrupSumber[]; onChange: () => void }) {
  const [kandidat, setKandidat] = useState<{ group_jid: string; group_name: string }[]>([]);
  const [tambah, setTambah] = useState("");
  const [busy, setBusy] = useState(false);
  const customer = grup.filter((g) => g.asal === "customer");
  const tambahan = grup.filter((g) => g.asal === "tambahan");

  useEffect(() => {
    void fetch("/api/service-tickets/grup-sumber", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setKandidat(d?.kandidat ?? []))
      .catch(() => {});
  }, [grup]);

  async function simpan(jid: string) {
    setBusy(true);
    await fetch("/api/service-tickets/grup-sumber", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ group_jid: jid }),
    }).catch(() => {});
    setTambah("");
    setBusy(false);
    onChange();
  }

  async function lepas(jid: string) {
    setBusy(true);
    await fetch(`/api/service-tickets/grup-sumber/${encodeURIComponent(jid)}`, { method: "DELETE" }).catch(() => {});
    setBusy(false);
    onChange();
  }

  return (
    <Card className="relative z-10 overflow-visible">
      <CardHeader>
        <CardTitle>Grup sumber</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="text-muted-foreground">
          Otomatis: <b>{customer.length}</b> grup berkategori customer (atur kategori di Monitor Grup WA › Pola Komunikasi). Grup lain
          yang ikut dibaca:
        </p>
        <div className="flex flex-wrap gap-1.5">
          {tambahan.length === 0 && <span className="text-muted-foreground">belum ada</span>}
          {tambahan.map((g) => (
            <Badge key={g.group_jid} variant="outline" className="gap-1">
              {g.group_name}
              <button type="button" disabled={busy} onClick={() => void lepas(g.group_jid)} aria-label={`lepas ${g.group_name}`}>
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
        <div className="flex max-w-md items-center gap-2">
          <Combobox
            id="st-grup-tambah"
            value={tambah}
            onChange={setTambah}
            options={kandidat.map((k) => ({ value: k.group_jid, label: k.group_name }))}
            placeholder="tambah grup lain…"
          />
          <Button size="sm" variant="outline" disabled={!tambah || busy} onClick={() => void simpan(tambah)}>
            Tambah
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function JadikanTicketDialog({
  pesan,
  onClose,
  onDone,
}: {
  pesan: PesanMasuk | null;
  onClose: () => void;
  onDone: (waMessageId: string) => void;
}) {
  const open = pesan != null;
  const teknisi = useTeknisiAktif(open);
  // Isian di-reset lewat `key` (dipasang induk per pesan), bukan efek.
  const [teks, setTeks] = useState(pesan?.body ?? "");
  const [severity, setSeverity] = useState("sedang");
  const [customer, setCustomer] = useState<CatalogChoice | null>(null);
  const [teknisiId, setTeknisiId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pesan) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/service-tickets/pesan-masuk/jadikan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          wa_message_id: pesan.wa_message_id,
          complaint_text: teks.trim(),
          customer_id: customer ? customer.id : null,
          severity,
          teknisi_id: teknisiId || undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "gagal membuat tiket");
      onDone(pesan.wa_message_id);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Jadikan service ticket</DialogTitle>
          <DialogDescription>
            {pesan ? `${pesan.group_name} · ${pesan.sender_name ?? "—"} · ${fmtWaktu(pesan.received_at)}` : ""}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="contents">
          <DialogBody className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="st-in-teks">Isi komplain *</Label>
              <Textarea id="st-in-teks" required rows={4} value={teks} onChange={(e) => setTeks(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="st-in-sev">Severity</Label>
              <Combobox id="st-in-sev" value={severity} onChange={(v) => setSeverity(v || "sedang")} options={SEVERITY_OPTIONS} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="st-in-cust">Customer (opsional)</Label>
              <CatalogPicker entity="customers" value={customer} onChange={setCustomer} inputId="st-in-cust" placeholder="kosong = pakai nama grup" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="st-in-tek">Teknisi (opsional)</Label>
              <Combobox
                id="st-in-tek"
                value={teknisiId}
                onChange={setTeknisiId}
                options={teknisi.map((t) => ({ value: t.id, label: t.nama }))}
                emptyOption="— assign nanti —"
                placeholder="pilih teknisi…"
              />
            </div>
            {error && <p className="text-destructive text-sm">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan ticket"}</Button>
            <DialogClose render={<Button type="button" variant="outline" />}>Batal</DialogClose>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
