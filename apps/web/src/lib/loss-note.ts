// Keterangan yang DITULIS pengaju saat memindah deal ke Lost.
// Di spt_state_log tersimpan sebagai `loss: <kategori> | <keterangan>` (transitionStage
// di apps/api/src/repo/deal.ts). Kategorinya sudah tampil sebagai badge, jadi dibuang.
// null = pengaju tak menulis apa-apa.
export function keteranganLost(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  const m = /^loss:\s*[^|]*(?:\|([\s\S]*))?$/.exec(s);
  return (m ? (m[1] ?? "") : s).trim() || null;
}
