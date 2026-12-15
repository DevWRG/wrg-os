// Katalog menu = SATU sumber kebenaran untuk: (a) render sidebar, (b) katalog
// fitur RBAC (tombol "Sync Fitur" → upsert ke tabel `feature`). Tambah item di
// sini → muncul di sidebar DAN bisa langsung di-sync jadi fitur yg bisa di-gate.
// feature.key = slug route (lihat featureKey()), selaras infra/postgres/init/044_rbac.sql.

import {
  Banknote,
  LayoutDashboard, LayoutGrid, Building2, Package, Boxes, ShoppingCart, Truck,
  Factory, Workflow, Receipt, BarChart3, ClipboardCheck, History, Settings,
  Send, FileText, ScrollText, UsersRound,
  Bell, MapPin, ListChecks, Swords, CalendarOff, CalendarDays, CalendarRange,
  Users, KeyRound, ShieldCheck, MessagesSquare, Gauge, Tags, SlidersHorizontal, Microscope, MonitorCheck, FileSignature, Gavel,
  Target, MapPinned, Contact, UserRound, Award, UserCheck, Crown, BookOpen, Calculator, Presentation, Megaphone, Library,
  Wallet, Coins, Route, Printer, ScanText,
  Wrench,
  CalendarClock,
  Ticket,
  PenLine,
  PackageMinus,
  CalendarCheck,
  Hourglass,
  FileCheck2,
  Car,
  Archive,
  Handshake,
  ClipboardList,
  QrCode,
  Stamp,
  TrendingUp,
  ShieldAlert,
  Landmark,
  Scale,
  Inbox,
  FileBarChart,
  PackageSearch,
  FileClock,
  HeartPulse,
  type LucideIcon,
  Radar, HardHat, Activity, UserPlus, Network, GitCompareArrows, HandCoins, FilePlus2, PiggyBank, Medal, Trophy, Crosshair, Flag, Layers, LineChart, Store, LifeBuoy, CalendarX, ShoppingBag, Grid3x3, ReceiptText, Droplets, PieChart, BadgeCheck, MessageCircleHeart, Cog, CalendarCog, FileImage, Armchair, NotebookPen, UserCog,
  FileSearch, FlaskConical, PackageOpen,
} from "lucide-react";

import { canOrLegacy, hasPerms } from "@/lib/perms";
import { canEditPricelistSetup, canViewPricelist, type AccessUser } from "@/lib/pricelist-access";
import { canViewOnboarding } from "@/lib/onboarding-access";
import { canViewPricebook, canViewPricebookSummary } from "@/lib/pricebook-access";
import { canViewKlasifikasi } from "@/lib/klasifikasi-access";
import { canViewJadwalTeknisi } from "@/lib/jadwal-teknisi-access";
import { canViewBonSparepart } from "@/lib/bon-sparepart-access";
import { canViewOrderWa } from "@/lib/order-wa-access";
import { canViewProductScorecard } from "@/lib/product-scorecard-access";
import { FITUR_PUTUSAN as FITUR_PUTUSAN_PERMINTAAN, canViewPermintaanProduk } from "@/lib/permintaan-produk-access";
import { canViewKsoKontrak } from "@/lib/kso-kontrak-access";
import { canViewArsipDokumen } from "@/lib/arsip-dokumen-access";
import { canViewProyekHd, canViewSimulatorHd, FITUR_MARGIN as FITUR_HD_MARGIN } from "@/lib/proyek-hd-access";
import { canViewCn } from "@/lib/cn-access";
import { canViewApThreeWay } from "@/lib/ap-three-way-access";
import { FITUR_BOTTOMLINE, FITUR_SUSUNAN, TAB_KSO, canViewKsoKomite } from "@/lib/kso-komite-access";
import { canViewAsetTetap } from "@/lib/aset-tetap-access";
import { canViewDoBelumFaktur } from "@/lib/do-belum-faktur-access";
import { canViewPenerbitanFaktur } from "@/lib/penerbitan-faktur-access";
import { canViewRegisterCek } from "@/lib/register-cek-access";
import { canViewPmfScorecard } from "@/lib/pmf-access";
import { canViewDirekturInbox } from "@/lib/direktur-inbox-access";
import { canViewReportLibrary } from "@/lib/report-library";
import { canViewKohort } from "@/lib/kohort-access";
import { canViewDocTracker } from "@/lib/doc-tracker-access";
import { canViewRaportList } from "@/lib/raport-access";
import { FITUR_DISIPLIN_AM } from "@/lib/disiplin-am-access";
import { canViewExecutive } from "@/lib/executive-access";
import { canViewSalesCommand } from "@/lib/sales-command-access";
import { FITUR_HARGA_BELI, FITUR_BASIS_BELI, canBukaDaftarAlat, canViewKso } from "@/lib/kso-access";
import { canViewNpkAm, canViewNpkAmSelf } from "@/lib/npk-access";
import { canViewInsentifTim } from "@/lib/insentif-access";
import { canViewDanaOps } from "@/lib/dana-ops-access";
import { canViewVendorManagement } from "@/lib/vendor-management-access";
import { canViewGaReporting } from "@/lib/ga-reporting-access";
import { canViewAuditFindings } from "@/lib/audit-finding-access";
import { canViewOvertime } from "@/lib/overtime-access";
import { canViewKasStation } from "@/lib/kas-station-access";
import { canViewKinerjaTeknisi, canViewTeknisiPlanReport } from "@/lib/kinerja-teknisi-access";
import { canViewRiwayatAlat } from "@/lib/riwayat-alat-access";
import { canViewBuktiPembayaran } from "@/lib/bukti-pembayaran-access";
import { canViewProfitabilitasArea } from "@/lib/profitabilitas-area-access";
import { canViewHppKonversi, FITUR_HPP_KONVERSI } from "@/lib/hpp-konversi-access";

// exact: sorot aktif hanya saat path persis (untuk route induk yg punya child,
// mis. /pricelist vs /pricelist/setup).
// show: gate identitas (title/role/hod_key) sebagai FALLBACK — dipakai selama
// fitur ini belum diatur di matriks Akses Grup. Begitu diatur, matriks yang
// menang (lihat navVisible di bawah + canOrLegacy di lib/perms).
export interface NavItem {
  title: string; url: string; icon: LucideIcon; badge?: string; exact?: boolean;
  // Prefix URL LAIN yang juga dianggap "sedang di menu ini" — dipakai saat sub-halaman
  // sebuah fitur hidup di route sendiri, bukan di bawah `url` (mis. "/sph/new" dibuat
  // dari menu "Sales Docs" tapi tak pernah otomatis nyorot krn beda prefix — /sph tak
  // startsWith /sales-docs). Tanpa ini sidebar diam total pas ada di sub-halamannya,
  // padahal user masih di alur fitur yang sama (ditemukan user 2026-09-07).
  matchPrefix?: string[];
  show?: (me: AccessUser | null) => boolean;
  // Menu KHUSUS admin/superuser: data/utilitas internal yang server-nya hanya melayani
  // admin. Matriks Akses Grup TIDAK bisa membukanya untuk grup lain dan menu ini tak
  // ikut katalog fitur (tak muncul sebagai centang di Akses Grup). Dulu pakai `show` →
  // canOrLegacy membiarkan matriks menang: Status Job tampil tapi datanya 403, dan
  // HoD Resolver (data diambil lewat gateway tanpa identitas) malah terbuka.
  hanyaAdmin?: boolean;
  // Override key fitur RBAC bila slug route ≠ key `feature` di DB. Contoh: route
  // "/plan-report" tetap pakai feature.key "dashboard" (hindari migrasi & re-grant
  // saat rename route). Default: featureKey(url).
  feature?: string;
  // Fitur RBAC LAIN yang dilayani menu ini — dipakai saat beberapa menu dilebur
  // jadi tab di satu route (mis. Pricelist + Pricelist Setup masuk Price Book).
  // Dua efeknya, dua-duanya wajib:
  //   1. navVisible: menu tampil kalau SALAH SATU fitur diizinkan. Tanpa ini, AM
  //      yang cuma diizinkan 'pricelist' ikut terbentur gate 'pricebook'.
  //   2. featureCatalog: key-nya tetap disemai ke katalog. Tanpa ini "Sync Fitur"
  //      menonaktifkan fitur yang menunya sudah lebur (dianggap zombie) → izin
  //      grup hilang tanpa satu pun pesan.
  //
  // Untuk menu yang DILEBUR jadi tab (evaluasi menu 19 Nov 2026), entri juga membawa:
  //   path — url menu lama. findNavItem mencocokkannya (prefiks terpanjang menang)
  //          dan mengembalikan item sintetis ber-key lama, jadi semua
  //          requireFeature("/path-lama") di BFF tetap memeriksa izin yang sama.
  //   show — gate identitas lama MENU ITU (hanya berlaku untuk tab-nya). JANGAN
  //          di-OR ke `show` induk: user di grup yang belum diatur akan lolos ke data
  //          induk lewat kunci lama tab.
  features?: NavFeature[];
  // Induk hasil peleburan: pemegang key TAB boleh membuka URL induk persis (untuk
  // melihat tab miliknya), tapi data induk — BFF requireFeature(url induk) dan rute
  // anak induk — hanya untuk pemegang key INDUK (navOwnVisible). Tanpa flag ini
  // navVisible meng-OR semua key tab, sehingga pemegang tab ikut membuka data induk.
  tabKetat?: boolean;
}
export interface NavFeature {
  key: string;
  name: string;
  path?: string;
  show?: (me: AccessUser | null) => boolean;
}
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { title: "Executive", url: "/executive", icon: Crown, badge: "NEW", show: canViewExecutive },
      { title: "Sales Overview", url: "/overview", icon: LayoutGrid, badge: "NEW" },
      { title: "WatchPoint HoD", url: "/watchpoint", icon: Gauge, badge: "NEW" },
    ],
  },
  {
    label: "HR",
    items: [
      // F178: tab Disiplin AM ber-kunci sendiri — grup AM memegang `dashboard`.
      { title: "Resume Plan & Report", url: "/plan-report", icon: LayoutDashboard, feature: "dashboard",
        features: [{ ...FITUR_DISIPLIN_AM, show: () => false }] },
      // Judul boleh diganti bebas; `url` JANGAN — feature.key diturunkan dari
      // featureKey(url), jadi mengubahnya bikin Sync Fitur menganggap 'todos'
      // zombie lalu menyemai kunci baru yang default TERTUTUP untuk semua grup
      // non-superuser (menu hilang tanpa ada yang merasa mencabut izin).
      { title: "Operation Plan & Report", url: "/todos", icon: ListChecks },
      { title: "Visits Plan & Report", url: "/visits", icon: MapPin },
      // #PLAN/#START/#REPORT Teknisi (F175) — tampilan sama dgn tab Plan & Report di Kinerja Teknisi.
      { title: "Teknisi Plan & Report", url: "/teknisi-plan-report", icon: HardHat, badge: "NEW", show: canViewTeknisiPlanReport },
      { title: "Reminders", url: "/reminders", icon: Bell },
      { title: "Holidays", url: "/holidays", icon: CalendarOff },
      { title: "Manage Leave", url: "/leave", icon: CalendarDays },
      { title: "Lembur (#OVERTIME)", url: "/overtime", icon: Hourglass, badge: "NEW", show: canViewOvertime },
      { title: "Raport Saya", url: "/raport", icon: Award, exact: true, badge: "NEW" },
      // F56 Onboarding Checklist Karyawan Baru — kunci izin "onboarding" (butuh Sync Fitur), tertutup default.
      { title: "Onboarding Karyawan", url: "/onboarding", icon: UserPlus, badge: "NEW", show: canViewOnboarding },
    ],
  },
  {
    label: "Sales",
    items: [
      { title: "Sales Calendar", url: "/calendar", icon: CalendarRange },
      // K12 (evaluasi menu 19 Nov 2026): Sales Alerts dilebur jadi tab "Aturan Alert".
      // Key `sales-alerts` tetap (features + path lama; BFF alert = lib/sales-analytics-
      // access → /sales-alerts). tabKetat: pemegang alert saja tak membaca data analitik.
      {
        title: "Sales Analytics", url: "/sales-analytics", icon: Target, badge: "NEW", tabKetat: true,
        features: [{ key: "sales-alerts", name: "Sales Analytics — tab Aturan Alert", path: "/sales-alerts" }],
      },
      { title: "Sales Command Center", url: "/sales-command", icon: Radar, badge: "NEW", show: canViewSalesCommand },
      // F90 #ORDER — antrean pesanan AM dari WhatsApp untuk Admin Sales; izin sendiri (Sync Fitur).
      { title: "Antrean Order", url: "/order-wa", icon: ShoppingCart, badge: "NEW", show: canViewOrderWa },
      // F6 Product Scorecard — kinerja per kategori/lini/brand/item; izin sendiri, tertutup default (Sync Fitur).
      // K15 (evaluasi menu 19 Nov 2026): Revenue per Lini (data sama: baris faktur ×
      // lini) dilebur jadi tab di sini → menu "Kinerja Produk". Key `revenue-stream`
      // tetap (features + path lama); tabKetat: pemegang tab lini saja (mis. Direktur)
      // tak membuka data/API Scorecard.
      {
        title: "Kinerja Produk", url: "/product-scorecard", icon: TrendingUp, badge: "NEW", show: canViewProductScorecard, tabKetat: true,
        features: [{ key: "revenue-stream", name: "Kinerja Produk — tab Revenue per Lini", path: "/revenue-stream" }],
      },
      // F171 Permintaan Produk Non-Master — log Komite Product Development (permintaan lapangan di
      // luar 1.000 SKU). Izin sendiri, tertutup default; sub-fitur putusan Direksi & ambang.
      { title: "Permintaan Produk", url: "/permintaan-produk", icon: PackageSearch, badge: "NEW", show: canViewPermintaanProduk,
        features: [FITUR_PUTUSAN_PERMINTAAN] },
      { title: "Competitor Intel", url: "/competitor", icon: Swords },
      // F65 Leads DICABUT dari menu 13 Okt 2026 (keputusan user): #LEADS kini
      // langsung jadi deal Prospecting di Pipeline. Tanpa item menu, Sync Fitur
      // berikutnya menonaktifkan fitur "leads" sendiri; halaman /leads dibiarkan.
      // F18 Demo & Trial — hasil demo/trial dinilai AM, konversi per produk.
      // Kunci izin sendiri ("demo-trial"); default tertutup.
      { title: "Demo & Trial", url: "/demo-trial", icon: Presentation, badge: "NEW" },
      // F173 Pameran — registrasi pengunjung lewat QR publik (/daftar/<slug>) + kupon undian
      // doorprize. Kunci izin sendiri ("pameran"); default tertutup.
      { title: "Pameran", url: "/pameran", icon: Store, badge: "NEW" },
      // F74 Kampanye (menyerap F46) — kampanye non-KSO per brand/item + periode,
      // realisasi faktur/SO otomatis. Kunci izin sendiri ("kampanye"); default tertutup.
      { title: "Kampanye", url: "/kampanye", icon: Megaphone, badge: "NEW" },
      // F130 Brosur & Video — brosur diunggah ke Google Drive (tautan publik),
      // video = tautan. Kunci izin sendiri ("brosur"); default tertutup.
      { title: "Brosur & Video", url: "/brosur", icon: Library, badge: "NEW" },
      { title: "Pipeline", url: "/pipeline", icon: Workflow },
      { title: "Kinerja Saya", url: "/me", icon: UserRound, badge: "NEW" },
      // F67 Insentif. Menu terpisah dari /insentif/tim karena PERTANYAANNYA beda:
      // ini "berapa insentif saya", itu batch payroll — bukan sekadar barisnya
      // lebih sedikit. Self-only untuk SEMUA peran, termasuk Direktur, jadi tak
      // perlu gate identitas di sini; yang menjaga barisnya adalah scope server
      // (PRD §E).
      { title: "Insentif Saya", url: "/insentif", icon: Wallet, badge: "NEW", exact: true },
      // Menu tim: SATU route untuk HoD + Finance + Direktur, dibedakan scope SERVER
      // (resolveAkses), bukan route terpisah — rancangan /insentif/hod +
      // /insentif/finance dibatalkan karena dua route = dua jalur query, dan yang
      // versi "semua" itu yang berbahaya. AM murni tak boleh melihat menu ini sama
      // sekali (§E.2.8: yang dibandingkan di sini angka penghasilan orang).
      //
      // Beda dari "Insentif Saya" di atas: item ini PUNYA `show`, supaya sebelum
      // grup dicentang di Akses Grup fallback-nya masih masuk akal (HoD/Direktur)
      // dan bukan tertutup untuk semua orang.
      { title: "Insentif Tim", url: "/insentif/tim", icon: Coins, badge: "NEW", show: canViewInsentifTim },
      // K9 (evaluasi menu 19 Nov 2026): Customers (revenue/churn/win-back per pelanggan)
      // dilebur ke Accounts jadi "Customer & Akun". Key `customers` tetap (features +
      // path lama /customers → ?tab=revenue); tabKetat: pemegang customers saja tidak
      // ikut membuka profil/kontak akun (/accounts/[id], /api/accounts).
      {
        title: "Customer & Akun", url: "/accounts", icon: Contact, badge: "NEW", tabKetat: true,
        features: [{ key: "customers", name: "Customer & Akun — tab Revenue, Churn & Win-back", path: "/customers" }],
      },
      { title: "AR Aging", url: "/ar", icon: Receipt },
      { title: "Sales Docs", url: "/sales-docs", icon: FileText, matchPrefix: ["/sph"] },
      { title: "Collection Drafts", url: "/collection-drafts", icon: Send },
      // Simulator KSO — running cost alat lab per test, hasil penggabungan
      // aplikasi terpisah `runningcost-zybio` jadi satu menu di sini. Beda dari
      // Price Book: itu harga JUAL barang, ini biaya operasional alat yang
      // dipakai sales menyusun skema KSO/CPRR di depan faskes. Master datanya
      // migrasi 074, rumusnya apps/web/src/lib/kso/formula.ts.
      { title: "Simulator KSO IVD", url: "/kso-simulator", icon: Calculator, badge: "NEW", show: canViewKso,
        // F145 Fase B (migrasi 264): kelola harga beli reagen & HPP alat — Finance;
        // basis "Harga beli" (lihat saja) — Komite / Finance / HOD Business
        features: [FITUR_HARGA_BELI, FITUR_BASIS_BELI] },
      // Produktivitas KSO — sisi lain dari Simulator: bukan menghitung skema di
      // depan faskes, tapi membaca hasilnya. Realisasi tes (spreadsheet master
      // aset) disandingkan dengan revenue Accurate untuk menghasilkan Rp/tes per
      // faskes. Data & aturan atribusinya di view kso_asset_produktivitas_v
      // (migrasi 097-105), bukan di TypeScript.
      //
      // Gate sama dengan Simulator atas keputusan user 2026-08-18 — perlu diingat
      // halaman ini memuat REVENUE PER FASKES, bukan sekadar harga alat.
      //
      // feature: "kso-simulator" — SENGAJA menumpang kunci izin Simulator, bukan
      // memakai slug rutenya sendiri. Tanpa override ini navVisible memakai
      // featureKey(url) = "kso-produktivitas"; begitu Sync Fitur menyemai baris
      // izin untuk kunci itu (deny bagi semua grup), menu hilang dari sidebar dan
      // layout dashboard menutup rutenya — padahal halaman & BFF meng-gate dengan
      // canViewKso yang terikat 'kso-simulator'. Hasilnya satu fitur butuh DUA
      // centang, dan yang kedua tidak pernah diminta.
      //
      // Kalau kelak akses ini dipisah dari Simulator (halaman ini memuat revenue
      // per faskes, Simulator tidak), hapus override ini DAN ganti gate di
      // apps/web/src/lib/kso-access.ts serta BFF — tiga tempat harus ikut, kalau
      // tidak menu dan halaman kembali menilai dengan kunci berbeda.
      //
      // SATU menu, dua TAB (Tabel per faskes | Ringkasan) — keputusan user 2026-08-18.
      // Ringkasan sempat berdiri sebagai menu sendiri (#911/#913) lalu digabung.
      // Aman dijadikan tab justru karena keduanya memakai kunci izin yang SAMA:
      // keberatan biasa terhadap tab — "tidak bisa dicentang sendiri di matriks Akses
      // Grup", seperti pada /pricebook — tidak berlaku di sini, tidak ada izin yang
      // hilang karena tidak pernah ada dua izin. Rute lamanya dipertahankan sebagai
      // redirect ke ?tab=ringkasan (lihat berkas page.tsx-nya).
      { title: "Produktivitas KSO", url: "/kso-produktivitas", icon: Microscope, badge: "NEW",
        feature: "kso-simulator", show: canViewKso },
      // Daftar Alat — SEMUA alat yang dikelola WRG, dengan status & sumber status
      // (migrasi 197; keputusan user 6 Okt 2026). Menumpang kunci izin yang SAMA
      // dengan Produktivitas KSO karena alasan yang sama (lihat di atas): halaman
      // dan BFF meng-gate dengan canViewKso, jadi kunci berbeda = dua centang.
      // F169: kunci tambahan 'kso-mutasi-alat' = tombol Pindah/tarik (teknisi).
      // Grup yang hanya punya kunci itu tetap melihat menu ini (navVisible
      // memeriksa `features`), tanpa ikut membuka Produktivitas KSO.
      { title: "Daftar Alat", url: "/kso-alat", icon: MonitorCheck, badge: "NEW",
        feature: "kso-simulator", show: canBukaDaftarAlat,
        features: [{ key: "kso-mutasi-alat", name: "Daftar Alat — catat pindah/tarik alat (teknisi)" }] },
      // F47 Kontrak KSO & Renewal — kunci izin SENDIRI (featureKey = "kso-kontrak"),
      // SENGAJA tak menumpang 'kso-simulator' seperti dua menu di atas: menu ini
      // MENULIS data (kontrak, status renewal), dan izin edit-nya dipisah dari
      // view. Default tertutup — butuh Sync Fitur + centang di Akses Grup.
      { title: "Kontrak KSO", url: "/kso-kontrak", icon: FileSignature, badge: "NEW", show: canViewKsoKontrak },
      // F170 Komite KSO — satu menu, tab per peran; tiap tab = kunci izin SENDIRI di Akses Grup
      // (keputusan 16 Okt). Kunci utama 'kso-komite' = tab Rencana Saya (AM); kunci tab lain
      // WAJIB terdaftar di `features` — kalau tidak, Sync Fitur mematikannya sebagai zombie.
      // API (repo/kso-komite.ts) memeriksa ulang izin tiap permintaan.
      { title: "Komite KSO", url: "/kso-komite", icon: Gavel, badge: "NEW", show: canViewKsoKomite,
        features: [...TAB_KSO.filter((t) => t.fitur !== "kso-komite").map((t) => ({ key: t.fitur, name: t.nama })), FITUR_SUSUNAN, ...FITUR_BOTTOMLINE] },
      // Proyek HD — tracker proyek hemodialisa Deal → layanan berjalan (pindahan app
      // terpisah berbasis Google Sheets, 13 Nov 2026). Kunci izin sendiri ('proyek-hd').
      { title: "Proyek HD", url: "/proyek-hd", icon: HeartPulse, badge: "NEW", show: canViewProyekHd },
      // Simulator HD — menu sendiri seperti Simulator KSO (keputusan user 16 Nov 2026), kunci
      // 'hd-simulator'. Tab Margin WRG = kunci 'proyek-hd-margin', WAJIB di `features`
      // supaya Sync Fitur tak mematikannya sebagai zombie. Default tertutup.
      { title: "Simulator KSO HD", url: "/hd-simulator", icon: Droplets, badge: "NEW", show: canViewSimulatorHd,
        features: [{ key: FITUR_HD_MARGIN, name: "Simulator KSO HD — tab Margin WRG (harga, biaya & margin)" }] },
      // Harga jual dibagi per PEMBACA, bukan per tabel:
      //   /pricebook            sales & AM — katalog + harga terpublikasi (071/043)
      //   /pricebook/ringkasan  Direktur + HoD — bacaan portofolio
      //   /pricebook/setup      HoD Business + Purchasing — HPP & margin (043/073)
      // Menu terpisah (bukan tab) supaya tiap muka punya baris izinnya sendiri di
      // matriks Akses Grup — sebuah tab tidak bisa dicentang sendiri.
      // Tabelnya tetap TIDAK digabung: HPP/margin wajib pisah dari tabel yang
      // dibaca sales — lihat komentar migrasi 073.
      {
        title: "Price Book & Pricelist", url: "/pricebook", icon: BookOpen, badge: "NEW", exact: true,
        show: (me) => canViewPricebook(me) || canViewPricelist(me),
        // Bekas menu "Pricelist" jadi tab di sini; key-nya harus tetap hidup, kalau
        // tidak Sync Fitur mematikannya sebagai zombie dan AM kehilangan akses.
        features: [{ key: "pricelist", name: "Pricelist (tab di Price Book)" }],
      },
      {
        title: "Ringkasan Price Book", url: "/pricebook/ringkasan", icon: BarChart3, badge: "NEW",
        show: canViewPricebookSummary,
      },
      {
        // feature override: pertahankan key lama 'pricelist-setup' walau route-nya
        // pindah, supaya izin grup yang sudah dicentang tidak perlu di-grant ulang.
        // Tab "Konversi satuan HPP" (migrasi 309) ikut di sini dengan kunci sendiri supaya
        // Finance bisa masuk tanpa ikut mendapat hak edit harga/publish.
        title: "Setup Harga", url: "/pricebook/setup", icon: SlidersHorizontal,
        feature: "pricelist-setup", show: (me) => canEditPricelistSetup(me) || canViewHppKonversi(me),
        features: [FITUR_HPP_KONVERSI],
      },
      // F20 — status klik per tender LPSE/E-Catalog (pesan masuk -> barang
      // dikirim -> selesai) + reminder kalau macet. Tak ada hashtag WA.
      { title: "LPSE / E-Catalog", url: "/lpse-tender", icon: FileSearch, badge: "NEW" },
    ],
  },
  {
    // Domain BUSINESS per board Roadmap (arahan user 15 Okt 2026) — dipisah dari "Sales".
    label: "Business",
    items: [
      // F48 PMF Scorecard — win-rate deal per brand x region. Kunci izin sendiri
      // (featureKey = "pmf-scorecard"), default tertutup: butuh Sync Fitur + centang Direktur/HoD Sales.
      { title: "PMF Scorecard", url: "/pmf-scorecard", icon: Crosshair, badge: "NEW", show: canViewPmfScorecard },
    ],
  },
  {
    label: "Analytics",
    items: [
      // NPK (F66) — gate identitas: Direktur = admin/superuser; self-view = HoD (hod_key).
      // F92 — 6 laporan eksekutif + Export PDF. Izin 'report-library': fallback Direktur/HoD/admin;
      // butuh Sync Fitur setelah deploy. Tiap laporan tetap ikut izin menu sumbernya.
      { title: "Report Library", url: "/report-library", icon: FileBarChart, badge: "NEW", show: canViewReportLibrary },
      // F96 Kohort & Lead Source — retensi customer per kohort kuartal + pipeline lead per sumber. Hanya baca,
      // agregat. Kunci izin "kohort", default tertutup: Sync Fitur + centang grup; sebelum itu fallback Direktur/HoD/admin.
      { title: "Kohort & Lead Source", url: "/kohort", icon: Layers, badge: "NEW", show: canViewKohort },
      { title: "NPK HOD", url: "/npk", icon: Medal, badge: "NEW", exact: true, show: (me) => me?.role === "admin" || me?.superuser === true },
      { title: "NPK Saya", url: "/npk/self", icon: UserCheck, badge: "NEW", show: (me) => !!me?.hod_key },
      // NPK level AM (078): matrix semua AM untuk Direktur+HoD, self-view untuk staff AM.
      { title: "NPK AM", url: "/npk/am", icon: Trophy, badge: "NEW", exact: true, show: canViewNpkAm },
      { title: "NPK AM (Saya)", url: "/npk/am-self", icon: BadgeCheck, badge: "NEW", show: canViewNpkAmSelf },
      // K18 opsi C (evaluasi menu 19 Nov 2026): Coaching Notes dilebur jadi tab "Catatan
      // Coaching". Key `coaching` tetap (features + path lama); tabKetat.
      {
        title: "Raport Karyawan 360", url: "/karyawan", icon: UsersRound, badge: "NEW", show: canViewRaportList, tabKetat: true,
        features: [{ key: "coaching", name: "Raport Karyawan 360 — tab Catatan Coaching", path: "/coaching" }],
      },
      { title: "RACI Matrix", url: "/people/raci", icon: Grid3x3, badge: "NEW" },
      { title: "Org Chart", url: "/people/org", icon: Building2, badge: "NEW" },
      { title: "Voice of Employee", url: "/people/voice", icon: MessageCircleHeart, badge: "NEW" },
      // F157 — data 6 form PIC Divisi (migrasi 168/170/171): SOP & tingkat otomasi,
      // RACI grain POSISI, kelengkapan form. RACI Matrix (grain KARYAWAN, bisa diedit)
      // tetap menu sendiri.
      //
      // K14 (evaluasi menu 19 Nov 2026): Spider Network dilebur jadi tab "Peta
      // Koordinasi". Premis lama ("Spider = observasi chat WA") sudah usang sejak
      // 7 Sep 2026 — kedua menu membaca data form PIC yang sama. Key `network` tetap
      // (features + path lama); tabKetat: accounting (network saja) & HoD (sop saja)
      // masing-masing hanya melihat tabnya. /network/graph (A9) tetap dicadangkan.
      {
        title: "SOP & Peta Koordinasi", url: "/sop-otomasi", icon: Network, badge: "NEW", tabKetat: true,
        features: [{ key: "network", name: "SOP & Peta Koordinasi — tab Peta Koordinasi", path: "/network" }],
      },
      { title: "Executive Briefings", url: "/briefings", icon: ScrollText },
      // F59 — antrean approval yang menunggu Direktur. Izin 'direktur-inbox': fallback
      // role direktur/admin/superuser; butuh Sync Fitur + centang grup Direktur setelah deploy.
      { title: "Direktur Inbox", url: "/direktur-inbox", icon: Inbox, badge: "NEW", show: canViewDirekturInbox },
    ],
  },
  {
    label: "Monitor",
    items: [
      // K1 (evaluasi menu 19 Nov 2026): Rekap + Resume + Pola Komunikasi + Members +
      // Digest History → satu menu lima tab (repo/proxy monitor & tabel monitor_digest
      // yang sama). Kelima key tetap (features + path lama; monitorGate & /api/digests
      // memeriksa izin yang sama); tabKetat: pemegang Resume saja (Komite) tak membuka
      // Rekap/digest.
      {
        title: "Monitor Grup WA", url: "/monitor/rekap", icon: MessagesSquare, tabKetat: true,
        features: [
          { key: "monitor-resume", name: "Monitor Grup WA — tab Resume Harian (AI)", path: "/monitor/resume" },
          { key: "monitor-pola", name: "Monitor Grup WA — tab Pola Komunikasi", path: "/monitor/pola" },
          { key: "monitor-members", name: "Monitor Grup WA — tab Anggota Grup WA", path: "/monitor/members" },
          { key: "digests", name: "Monitor Grup WA — tab Riwayat Digest", path: "/digests" },
        ],
      },
    ],
  },
  {
    label: "Aftersales",
    items: [
      // K16 (evaluasi menu 19 Nov 2026): Readiness Board (kapasitas teknisi, jadwal
      // install, laporan lapangan) dilebur jadi tab di sini. Key `readiness-board`
      // tetap (features + path lama); tabKetat.
      {
        title: "Instalasi Alat", url: "/installations", icon: Wrench, badge: "NEW", tabKetat: true,
        features: [{ key: "readiness-board", name: "Instalasi Alat — tab Kapasitas/Jadwal/Laporan", path: "/readiness-board" }],
      },
      { title: "Service Tickets", url: "/service-tickets", icon: Ticket, badge: "NEW" },
      { title: "PM & Kalibrasi", url: "/maintenance", icon: CalendarClock, badge: "NEW" },
      // F25 Uji Profisiensi Document Registry — sertifikat per RS, tracking
      // ED (annual renewal). Role min Karyawan, tanpa `show` (semua role login
      // boleh), pola sama dgn F39/F134.
      { title: "Uji Profisiensi", url: "/proficiency-tests", icon: FlaskConical, badge: "NEW" },
      // Kinerja Teknisi — jadwal per teknisi + Plan & Report (waktu kerja, SLA tiket vs ETA, kepatuhan).
      // Kunci "kinerja-teknisi" (teknisi: hanya dirinya) + "kinerja-teknisi-semua" (HoD Aftersales: semua);
      // default tertutup, fallback direktur/admin/superuser. Cakupan ditegakkan apps/api.
      { title: "Kinerja Teknisi", url: "/kinerja-teknisi", icon: HardHat, badge: "NEW", show: canViewKinerjaTeknisi,
        features: [{ key: "kinerja-teknisi-semua", name: "Kinerja Teknisi — lihat semua teknisi" }] },
      // F176 Riwayat Alat — riwayat PM/servis per alat (SN), ikut alat ke faskes mana pun. Kunci "riwayat-alat":
      // pemegangnya melihat SEMUA alat; default tertutup, fallback direktur/admin/superuser.
      { title: "Riwayat Alat", url: "/riwayat-alat", icon: History, badge: "NEW", show: canViewRiwayatAlat },
    ],
  },
  {
    label: "Operations",
    items: [
      // K2 (evaluasi menu 19 Nov 2026): Inventory (sumber sama: cermin accurate_item)
      // dilebur jadi tab "Stok". Key `inventory` tetap (features + path lama); tabKetat.
      // Stok Gudang & ED Watch sengaja TIDAK ikut (dipecah agar bisa di-grant terpisah).
      {
        title: "Katalog & Stok (Accurate)", url: "/products", icon: Package, tabKetat: true,
        features: [{ key: "inventory", name: "Katalog & Stok — tab Stok", path: "/inventory" }],
      },
      // Master klasifikasi 4 level + penerbit kode produk KK.PP.CC.SSS.NNNN
      // (migrasi 072). Beda dari Products: Products itu mirror item Accurate,
      // menu ini yang MENENTUKAN kode produknya sebelum masuk Accurate.
      { title: "Klasifikasi Produk", url: "/klasifikasi-produk", icon: Tags, badge: "NEW", show: canViewKlasifikasi },
      { title: "Orders", url: "/orders", icon: ShoppingBag },
      { title: "Shipments", url: "/shipments", icon: Truck },
      { title: "Suppliers", url: "/suppliers", icon: Factory },
      { title: "HITL Review", url: "/hitl", icon: ClipboardCheck },
      // F11 — base/generic approval engine (chain HoD Sales→Bisnis→After
      // Sales→Supply Chain→Direktur), bukan spesifik 1 proses OPS — badge NEW
      // krn baru & kontak per-tahap masih perlu diisi manual (lihat /config).
      { title: "Approval Requests", url: "/approval-requests", icon: Stamp, badge: "NEW" },
      // F154 Jadwal Kunjungan Rutin Teknisi — izin sendiri, tertutup default (Sync Fitur).
      { title: "Jadwal Teknisi", url: "/jadwal-teknisi", icon: CalendarCog, badge: "NEW", show: canViewJadwalTeknisi },
      // F155 Bon Sparepart Teknisi (#BON/#OPNAME) — izin sendiri, tertutup default (Sync Fitur).
      { title: "Bon Sparepart", url: "/bon-sparepart", icon: Cog, badge: "NEW", show: canViewBonSparepart },
    ],
  },
  {
    // Domain Shipping (F43/F44) — standalone, tidak tergantung shipment_tracking/
    // pickup_plan (branch F12/F42/F45/F93 belum merge ke dev). Role min
    // Karyawan: semua tim boleh mencatat & lihat performa pengiriman /
    // mendefinisikan standar cetak dokumen.
    label: "Shipping",
    items: [
      { title: "Spesifikasi Cetak Dokumen", url: "/print-spec", icon: Printer, badge: "NEW" },
      // K4 (evaluasi menu 19 Nov 2026): Kurir Performance (F43, agregat atas data
      // tracking ini) dilebur jadi tab "Kinerja Kurir". Key `courier-performance`
      // tetap (features + path lama); tabKetat.
      {
        title: "Tracking Pengiriman", url: "/shipment-tracking", icon: Route, badge: "NEW", tabKetat: true,
        features: [{ key: "courier-performance", name: "Tracking Pengiriman — tab Kinerja Kurir", path: "/courier-performance" }],
      },
      // DOC — rekap dokumen per transaksi (7 state: Draft → … → Closed), dihitung dari SO/SJ/BAST/faktur/Arsip.
      { title: "Document Tracker", url: "/doc-tracker", icon: FileCheck2, badge: "NEW", show: canViewDocTracker },
      // F45 — rencana trip kurir + cek H-1 (libur & PIC). Beda dari Shipments
      // (mirror delivery-order Accurate, sudah terjadi): ini jadwal KE DEPAN.
      { title: "Jadwal Kirim-Tagih", url: "/pickup-plan", icon: CalendarCheck, badge: "NEW" },
    ],
  },
  {
    // Domain PURCHASING per board Roadmap — dipisah dari "Operations" (keranjang
    // mirror Accurate) atas arahan Direktur, supaya sidebar cermin domain fitur.
    label: "Purchasing",
    items: [
      // F37 — route berdiri sendiri, dipisah dari /inventory (yang dulu 1
      // halaman 2 tab). Key RBAC-nya sendiri (`stok-gudang`, auto dari URL),
      // jadi bisa digrant terpisah dari izin Inventory di Akses Grup.
      { title: "Stok Gudang", url: "/stok-gudang", icon: Boxes, badge: "NEW" },
      { title: "Supplier ETA", url: "/supplier-eta", icon: PackageOpen, badge: "NEW" },
      // F38 — sama perlakuan spt Stok Gudang: dulu tab ketiga di /inventory,
      // sekarang route sendiri dgn key RBAC sendiri (`ed-watch`).
      { title: "ED & Kedaluwarsa", url: "/ed-watch", icon: CalendarX, badge: "NEW" },
      // F13 PO Tracker + Sistem Barang Masuk — satu PO ke vendor + riwayat
      // penerimaan barang per item (migrasi 078), bukan Accurate mirror.
      //
      // K3 (evaluasi menu 19 Nov 2026): Inbound Receiving (F36) dilebur jadi tab
      // "Checklist Penerimaan" di sini. Key `inbound-receiving` TETAP (features +
      // path lama → semua requireFeature("/inbound-receiving") memeriksa izin yang
      // sama); tabKetat: pemegang tab Penerimaan saja tak bisa membuka data PO.
      {
        title: "PO & Penerimaan Barang", url: "/purchase-orders", icon: ClipboardList, badge: "NEW", tabKetat: true,
        features: [{ key: "inbound-receiving", name: "PO & Penerimaan — tab Checklist Penerimaan", path: "/inbound-receiving" }],
      },
      // F19 — scan buffer (di sini) + ED (F38) → usulan forecast, Supply
      // Chain review/edit, ajukan ke approval berjenjang F11. Ditaruh
      // Purchasing (bukan CRM spt label blueprint) krn pemakainya
      // Supply Chain + datanya dari Stok Gudang/ED Watch section ini.
      { title: "Forecast Submission", url: "/forecast-submission", icon: LineChart, badge: "NEW" },
    ],
  },
  {
    // DOC #KLAIM (FR-DOC-01) — domain board literally "DOC", tak cocok masuk
    // grup existing manapun, grup sendiri (pola sama F139 bikin grup "GA").
    label: "DOC",
    items: [
      { title: "Klaim OCR", url: "/doc-klaim", icon: ScanText, badge: "NEW" },
      // F156 Arsip Dokumen — kunci izin sendiri ("arsip-dokumen"), default tertutup.
      { title: "Arsip Dokumen", url: "/arsip-dokumen", icon: Archive, badge: "NEW", show: canViewArsipDokumen },
    ],
  },
  {
    // F60 — domain board literally "CROSS" (governance/AGC), tak cocok masuk
    // grup existing manapun, grup sendiri (pola sama DOC/F-CASHIN bikin grup
    // "DOC"). Fallback identitas SENGAJA sempit (admin/direktur saja, lihat
    // audit-finding-access.ts) — post-fraud context, bukan fitur operasional
    // biasa yang default terbuka utk semua Karyawan.
    label: "Governance",
    items: [
      {
        title: "Audit Findings", url: "/audit-findings", icon: ShieldAlert, badge: "NEW",
        matchPrefix: ["/audit-findings/config"], show: canViewAuditFindings,
      },
    ],
  },
  {
    label: "General Affairs",
    items: [
      { title: "Dana Ops", url: "/dana-ops", icon: HandCoins, badge: "NEW", show: canViewDanaOps },
      // K5 opsi B (evaluasi menu 19 Nov 2026): ATK Master + Stock In + Stock Opname
      // = pekerjaan tim GA → satu menu "Kelola ATK" tiga tab. Key atk-stock-in &
      // atk-stock-opname tetap (features + path lama); tabKetat. Stock Out TETAP
      // menu sendiri (self-service karyawan) — lihat catatan F49 di bawah.
      {
        title: "Kelola ATK", url: "/atk-master", icon: PenLine, badge: "NEW", tabKetat: true,
        features: [
          { key: "atk-stock-in", name: "Kelola ATK — tab Barang Masuk", path: "/atk-stock-in" },
          { key: "atk-stock-opname", name: "Kelola ATK — tab Stock Opname", path: "/atk-stock-opname" },
        ],
      },
      // F49 sengaja 2 menu/feature-key terpisah (bukan 1 halaman gabungan):
      // Stock In = tim GA (pencatatan pembelian/penerimaan), Stock Out = tim
      // mana pun (self-service pengambilan barang). Belum di-gate identitas
      // ("show") krn sistem ini belum punya konsep departemen/tim di data
      // user — Direktur atur siapa boleh apa lewat Akses Grup (feature key
      // "atk-stock-in" vs "atk-stock-out", auto dari url).
      { title: "ATK Stock Out", url: "/atk-stock-out", icon: PackageMinus, badge: "NEW" },
      // F140 Vendor Management + Contract Expiry Alerts — master vendor/partner
      // lokal + riwayat kontrak, status masa berlaku computed di query (tanpa
      // WA/cron — dikonfirmasi user). Role min HOD (data komersial vendor),
      // `show` di sini fallback identitas, gate nyata di BFF requireHodOrAdmin().
      { title: "Vendor Management", url: "/vendor-management", icon: Handshake, badge: "NEW", show: canViewVendorManagement },
      // Dulu grup terpisah "GA" (F132/F139/F138) di samping grup "General
      // Affairs" — dua grup untuk satu domain. Digabung 30 Sep 2026; key fitur
      // tak berubah (diturunkan dari url), hanya `section` di katalog fitur.
      // F132 Aset Master — single source of truth aset kantor, fondasi F133
      // (assignment/transfer) & F137 (maintenance). 1 menu, 4 tab
      // (Aset/Kategori/Maintenance/Vendor) — arahan Direktur eksplisit F52 gabung
      // ke F132 juga di level MENU. Tab Tiket IT dicabut 11 Nov 2026 (diserap
      // Helpdesk GA, migrasi 306) — fitur "it-asset" ikut dibuang dari katalog.
      {
        // K6 (evaluasi menu 19 Nov 2026): Relokasi Aset dilebur jadi tab "Riwayat
        // Relokasi". Key `ga-relokasi` tetap (features + path lama); tabKetat:
        // pemegang tab relokasi saja tak membuka data Aset GA.
        title: "Aset GA", url: "/ga-aset", icon: Armchair, badge: "NEW", tabKetat: true,
        // ga-finance-approval = tombol "Approve Finance" Maintenance GA (F137)
        // di halaman ini. Dulu cuma disemai migrasi 089, bukan dari menu, jadi
        // tiap Sync Fitur menganggapnya zombie dan MENONAKTIFKANNYA — gate-nya
        // lalu jatuh diam-diam ke fallback title "finance", centang di Akses
        // Grup tak berlaku. Didaftarkan di sini supaya ikut katalog.
        features: [
          { key: "ga-finance-approval", name: "Approval Finance — Maintenance GA" },
          { key: "ga-relokasi", name: "Aset GA — tab Riwayat Relokasi", path: "/ga-relokasi" },
        ],
      },
      // F53 Stiker Aset & F50 Kendaraan Operasional — dulu di grup Operations,
      // dipindah ke General Affairs atas arahan user 5 Okt 2026 (pengelolanya
      // tim GA). Key fitur tak berubah (diturunkan dari url), hanya `section`.
      { title: "Stiker Aset", url: "/asset-tag", icon: QrCode, badge: "NEW" },
      { title: "Kendaraan Operasional", url: "/vehicles", icon: Car, badge: "NEW" },
      { title: "Helpdesk GA", url: "/ga-helpdesk", icon: LifeBuoy, badge: "NEW" },
      { title: "Pengajuan Dana Operasional", url: "/fund-requests", icon: FilePlus2, badge: "NEW" },
      // F141 — konsolidasi laporan 6 modul GA (F49 ATK+F54 Materai, F50
      // Kendaraan, F51 Dana Ops, F52 IT Asset, F53 Stiker Aset). Role min HOD
      // (disamakan dgn gate paling ketat di antara modul sumber, F51 Dana Ops)
      // krn agregasi menaikkan sensitivitas data yg sebagian sumbernya terbuka.
      { title: "GA Reporting & Analytics", url: "/ga-reporting", icon: PieChart, badge: "NEW", show: canViewGaReporting },
    ],
  },
  {
    // F-CASHIN — Mitigasi Uang Masuk Harian. Pemakainya Finance (bukan Sales/
    // Operations) dan datanya rekening bank, jadi dibuat grup sendiri daripada
    // dipaksa masuk grup yang temanya lain.
    label: "Finance",
    items: [
      { title: "Uang Masuk", url: "/uang-masuk", icon: Banknote, badge: "NEW" },
      // F34 Aset Tetap — cermin register Accurate. Kunci izin sendiri
      // (featureKey = "aset-tetap"), default tertutup: butuh Sync Fitur + centang.
      { title: "Aset Tetap", url: "/aset-tetap", icon: Landmark, badge: "NEW", show: canViewAsetTetap },
      // F149 (dipersempit) — DO/SJ terkirim yang belum difakturkan, dari cermin Accurate.
      // Kunci izin sendiri ("do-belum-faktur"), default tertutup: butuh Sync Fitur + centang.
      // K7 (evaluasi menu 19 Nov 2026): Penerbitan Faktur (F10 — alarm fakturis diam,
      // beban akun fakturis, faktur revisi) dilebur jadi tab menu "Faktur" ini. Key
      // `penerbitan-faktur` tetap (features + path lama); tabKetat: pemegang satu tab
      // tak membuka data tab lainnya.
      {
        title: "Faktur", url: "/do-belum-faktur", icon: FileClock, badge: "NEW", show: canViewDoBelumFaktur, tabKetat: true,
        features: [{ key: "penerbitan-faktur", name: "Faktur — tab Penerbitan & Revisi Faktur", path: "/penerbitan-faktur", show: canViewPenerbitanFaktur }],
      },
      // F10 (ambil alih F29) — register cek/giro keluar: kasir input → HoD Finance setuju → serahkan → cair.
      // Kunci izin sendiri ("register-cek"): tambah = kasir, ubah = penyetuju. Default tertutup.
      { title: "Register Cek", url: "/register-cek", icon: NotebookPen, badge: "NEW", show: canViewRegisterCek },
      // F151 CN (Kredit Note) — rebate customer per kontrak, dasar faktur; Sales → HoD → Finance → GA.
      // Kunci izin sendiri ("cn", featureKey dari url), default tertutup: butuh Sync Fitur + centang.
      { title: "Kredit Note (CN)", url: "/cn", icon: ReceiptText, badge: "NEW", show: canViewCn },
      // F152 3-Way Match Faktur Pembelian (AP) — faktur vendor Accurate vs PO vs penerimaan, toleransi 0%.
      // Read-only. Kunci izin sendiri ("ap-three-way", featureKey dari url), default tertutup: Sync Fitur + centang.
      { title: "3-Way Match AP", url: "/ap-three-way", icon: GitCompareArrows, badge: "NEW", show: canViewApThreeWay },
      // F33 Kas Station — kas harian cabang → rekap mingguan → approval pusat → realisasi.
      // Dua kunci izin: "kas-station" (station: catat & ajukan) dan "kas-station-review"
      // (pusat: lihat rekap, approve/reject, realisasi). Default tertutup: butuh Sync Fitur +
      // centang grup; sebelum itu fallback direktur/admin/superuser.
      { title: "Kas Station", url: "/kas-station", icon: PiggyBank, badge: "NEW", show: canViewKasStation,
        features: [{ key: "kas-station-review", name: "Kas Station — review pusat (approve & realisasi)" }] },
      // F32 Bukti Pembayaran — foto bukti bayar + kode pengajuan, diunggah admin di dashboard
      // (tanpa OCR/WA/Accurate). Kunci izin "bukti-pembayaran" (view/create), default tertutup:
      // butuh Sync Fitur + centang grup; sebelum itu fallback Direktur/Finance/admin.
      { title: "Bukti Pembayaran", url: "/bukti-pembayaran", icon: FileImage, badge: "NEW", show: canViewBuktiPembayaran },
      // F150 Profitabilitas Area — biaya operasional vs revenue netto per area. Tahap 1: revenue
      // hidup, biaya/profit menunggu data Accurate. Kunci izin "profitabilitas-area", default
      // tertutup: butuh Sync Fitur + centang grup; sebelum itu fallback Direktur/admin (penuh)
      // dan HoD (cabang sendiri).
      { title: "Profitabilitas Area", url: "/profitabilitas-area", icon: Scale, badge: "NEW", show: canViewProfitabilitasArea },
    ],
  },
  {
    label: "Admin",
    items: [
      { title: "Sales Targets", url: "/sales/targets", icon: Flag },
      { title: "AM → Cabang", url: "/am-cabang", icon: MapPinned },
      { title: "Users", url: "/users", icon: Users },
      { title: "User Access", url: "/user-access", icon: KeyRound },
      { title: "Akses Grup", url: "/access-groups", icon: ShieldCheck },
      // F121 HoD Resolver: utilitas data-quality (preview atasan_raw → HoD kanonik),
      // bukan analytics harian → grup Admin, gate admin/superuser.
      { title: "HoD Resolver", url: "/people/hod-resolve", icon: UserCog, hanyaAdmin: true },
      // Papan status job terjadwal (prioritas Direktur 20 Okt, migrasi 275) — utilitas operasional
      // server, gate admin/superuser seperti HoD Resolver.
      { title: "Status Job", url: "/status-job", icon: Activity, badge: "NEW", hanyaAdmin: true },
      { title: "Settings", url: "/settings", icon: Settings },
    ],
  },
];

// Menu yang SUDAH ada di `dev` tapi BELUM ada di `main`/prod (antrean promosi
// #1282). Sidebar memasang badge "DEV" di menu ini supaya penguji di tumpukan dev
// (:3300) tahu mana yang belum live — lihat devOnlyBadge(). Badge TIDAK pernah
// tampil di build produksi (NEXT_PUBLIC_BUILD_CHANNEL === "production", yaitu build
// dari `main`), jadi Set ini aman ikut terbawa saat promosi.
// Dicocokkan manual lawan nav.ts di `main` (audit katalog 30 Sep 2026: 33 menu).
// Rawat: saat satu menu dipromosikan satuan ke main → hapus url-nya dari sini;
// saat #1282 merge → kosongkan Set ini.
export const DEV_ONLY_URLS: ReadonlySet<string> = new Set([
  "/sales-command",
  "/approval-requests",
  "/doc-klaim",
  "/forecast-submission",
  "/installations",
  "/lpse-tender",
  "/maintenance",
  "/proficiency-tests",
  "/service-tickets",
  "/supplier-eta",
]);

export function devOnlyBadge(url: string, buildChannel: string | undefined): boolean {
  return buildChannel !== "production" && DEV_ONLY_URLS.has(url);
}

// Fitur (RBAC) per item = slug route: /monitor/rekap → "monitor-rekap" (= feature.key).
export const featureKey = (url: string) => url.replace(/^\//, "").replace(/\//g, "-");

// Apakah item menu tampil untuk user ini. Urutan:
//   1. Izin RBAC belum tersedia (auth mati / belum login) → pakai `show`, atau tampil.
//   2. admin/superuser → semua tampil (anti-lockout, lewat can()/canOrLegacy).
//   3. Fitur sudah punya baris izin di grup user → matriks Akses Grup yang menentukan.
//   4. Belum diatur → `show` (gate identitas lama); tanpa `show` → tidak tampil.
// Poin 3 yang bikin centang admin di Akses Grup benar-benar berlaku ke sidebar,
// termasuk untuk item ber-`show` (Pricelist, Executive, Karyawan 360, NPK).
//   5. Menu hasil peleburan (`features`) tampil kalau SALAH SATU fitur yang
//      dilayaninya diizinkan — kalau tidak, orang yang cuma diizinkan fitur lama
//      (mis. AM dengan 'pricelist') terbentur gate fitur induknya.
export const adalahAdmin = (me: AccessUser | null): boolean => me?.role === "admin" || me?.superuser === true;

// Izin atas menu INDUK saja: key induk + gate identitas induk sendiri, tak pernah
// key/gate tab hasil peleburan. Dipakai untuk data induk pada menu `tabKetat`.
// Entri `features` TANPA `path` (mis. ga-finance-approval di Aset GA) adalah
// sub-izin aksi di halaman induk itu sendiri, bukan menu lain yang dilebur —
// tetap dihitung izin induk, supaya memasang tabKetat tak mencabut aksesnya.
export function navOwnVisible(me: AccessUser | null, it: NavItem): boolean {
  if (it.hanyaAdmin) return adalahAdmin(me);
  const key = it.feature ?? featureKey(it.url);
  if (!hasPerms(me)) return it.show ? it.show(me) : true;
  if (canOrLegacy(me, key, it.show ? it.show(me) : false)) return true;
  return (it.features ?? []).some((f) => !f.path && tabVisible(me, f));
}

// Izin atas satu tab (entri `features`) — key tab + gate identitas tab itu sendiri.
// Selaras can() untuk entri tanpa `show` (perilaku lama Price Book/Komite KSO).
export function tabVisible(me: AccessUser | null, f: NavFeature): boolean {
  if (!hasPerms(me)) return f.show ? f.show(me) : false;
  return canOrLegacy(me, f.key, f.show ? f.show(me) : false);
}

export function navVisible(me: AccessUser | null, it: NavItem): boolean {
  if (navOwnVisible(me, it)) return true;
  return (it.features ?? []).some((f) => tabVisible(me, f));
}

// Gerbang halaman/BFF untuk item yang ditemukan findNavItem. Menu `tabKetat`:
// URL induk persis boleh dibuka pemegang tab (halamannya hanya merender tab yang
// diizinkan); rute anak & data induk butuh izin induk.
export function navGate(me: AccessUser | null, it: NavItem, pathname?: string): boolean {
  if (!it.tabKetat) return navVisible(me, it);
  const path = pathname?.replace(/\/+$/, "");
  return path === it.url ? navVisible(me, it) : navOwnVisible(me, it);
}

// Halaman "rumah" untuk user ini. Default tetap Sales Overview; kalau user tak
// berizin ke situ → item menu pertama yang boleh dia lihat. Dipakai root "/"
// (tujuan setelah login & link logo/breadcrumb): tanpa ini user tanpa izin
// /overview mendarat di halaman "Akses ditolak" tepat setelah login.
const HOME_DEFAULT = "/overview";

export function homePath(me: AccessUser | null): string {
  const items = NAV.flatMap((g) => g.items);
  const fallback = items.find((it) => it.url === HOME_DEFAULT);
  if (fallback && navVisible(me, fallback)) return HOME_DEFAULT;
  return items.find((it) => navVisible(me, it))?.url ?? HOME_DEFAULT;
}

// Item menu yang "memiliki" sebuah pathname — dipakai layout dashboard untuk
// menegakkan izin di level rute (menu tersembunyi = halaman tertutup, termasuk
// bila URL-nya diketik langsung). Cocokkan yang PALING panjang: /pricelist/setup
// harus kena item Pricelist Setup, bukan Pricelist. Rute anak ikut induknya
// (/visits/123 → Visits). Pathname di luar katalog menu → null (tak di-gate).
export function findNavItem(pathname: string, nav: NavGroup[] = NAV): NavItem | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  let best: NavItem | null = null;
  let bestLen = -1;
  for (const g of nav) {
    for (const it of g.items) {
      // Path menu lama yang dilebur jadi tab → item sintetis ber-key lama, supaya
      // requireFeature("/path-lama") & gerbang rute tetap memeriksa izin tab itu.
      for (const f of it.features ?? []) {
        if (!f.path || (path !== f.path && !path.startsWith(`${f.path}/`))) continue;
        if (f.path.length > bestLen) {
          best = { title: f.name, url: f.path, icon: it.icon, feature: f.key, show: f.show };
          bestLen = f.path.length;
        }
      }
      // `matchPrefix` WAJIB ikut dipertimbangkan, bukan cuma `url`. Ia menyatakan
      // "rute ini milik menu ini" — dan karena gate rute di (dashboard)/layout.tsx
      // memakai fungsi ini, prefiks yang tak ikut dihitung = rute yang TIDAK
      // di-gate sama sekali (findNavItem → null → layout melewatinya).
      //
      // Kejadian nyatanya: "/sph/new" (form SPH) milik menu Sales Docs
      // (url "/sales-docs", matchPrefix ["/sph"]). Karena dulu hanya `url` yang
      // dicocokkan, halaman itu terbuka untuk SIAPA PUN yang bisa login —
      // termasuk viewer — walau menunya tersembunyi. Menyembunyikan menu bukan
      // gerbang; ketik URL-nya langsung tetap tembus.
      for (const p of [it.url, ...(it.matchPrefix ?? [])]) {
        if (path !== p && !path.startsWith(`${p}/`)) continue;
        // prefiks terpanjang menang (mis. "/insentif/tim" mengalahkan "/insentif")
        if (p.length > bestLen) {
          best = it;
          bestLen = p.length;
        }
      }
    }
  }
  return best;
}

export interface FeatureCatalogRow { key: string; name: string; section: string; path: string; sort: number }

// Katalog fitur datar utk Sync (dikirim ke /admin/access/features/sync).
export function featureCatalog(): FeatureCatalogRow[] {
  const rows: FeatureCatalogRow[] = [];
  // Satu kunci cukup SEKALI. Dua item menu boleh menumpang kunci izin yang sama
  // lewat override `feature` (mis. Produktivitas KSO menumpang 'kso-simulator'),
  // dan tanpa dedup ini keduanya terkirim ke /admin/access/features/sync. Di sana
  // upsert-nya berurutan dengan DO UPDATE SET name/path, jadi item yang BELAKANGAN
  // menimpa nama & path milik yang duluan — baris "Simulator KSO" di matriks Akses
  // Grup berganti nama jadi "Produktivitas KSO" tanpa ada yang meminta.
  // Kemunculan PERTAMA yang dipertahankan: itu item pemilik kunci aslinya.
  const seen = new Set<string>();
  const push = (r: FeatureCatalogRow) => { if (!seen.has(r.key)) { seen.add(r.key); rows.push(r); } };
  let sort = 10;
  for (const g of NAV) {
    for (const it of g.items) {
      // Menu khusus admin tak bisa diatur lewat matriks — jangan tampilkan centangnya.
      if (it.hanyaAdmin) continue;
      push({ key: it.feature ?? featureKey(it.url), name: it.title, section: g.label, path: it.url, sort });
      sort += 10;
      // Fitur yang menunya sudah lebur jadi tab tetap ikut disemai — kalau tidak,
      // Sync Fitur menganggapnya zombie dan mematikannya (izin grup hilang senyap).
      for (const f of it.features ?? []) {
        push({ key: f.key, name: f.name, section: g.label, path: it.url, sort });
        sort += 10;
      }
    }
  }
  return rows;
}
