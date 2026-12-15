import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { isInsideRoot, mediaRootWa, rootDariScope } from "./media-akses.js";
import { homedir } from "node:os";

import { serve } from "@hono/node-server";
import postgres from "postgres";
import {
  Hono,
  Context,
} from "hono";

import type { EventEnvelope } from "@wrg/types";
import { isEventEnvelope } from "./envelope.js";
import { parsePlan } from "./parsers/plan.js";
import { parseReport } from "./parsers/report.js";
import { matchCustomer, type PlanCandidate } from "./parsers/fuzzy.js";
import { isDbEnabled, pingDb } from "./db.js";
import { waPreflight, sendViaWaGateway, type WaSendResult } from "./wasend.js";
import { processUnprocessed, isInboundEnabled } from "./repo/inbound.js";
import { syncAccurateInvoices, syncVendors, syncItems, syncSalesOrders, syncDeliveryOrders, syncCustomers, syncSalesOrderItems, syncDeliveryOrderItems, syncItemStockBranch, getDeliveryOrderItems, getSalesOrderItems, getVendorDetail, accurateConfigured, syncFixedAssets, fixedAssetSyncBusy, refreshOpenInvoices, openRefreshBusy, syncPurchaseOrders, purchaseOrderSyncBusy, syncReceiveItems, receiveItemSyncBusy, syncPurchaseInvoices, purchaseInvoiceSyncBusy, syncPurchaseInvoiceRiwayat, riwayatBeliSyncBusy } from "./repo/accurateSync.js";
import { ApError, getFaktur as getFakturAp, listFaktur as listFakturAp } from "./repo/ap-three-way.js";
import { listAsetTetap, ringkasanAsetTetap, jadwalAsetTetap, simpanOverrideAsetTetap, type AsetTetapFilter } from "./repo/asetTetap.js";
import { pratinjauRekon, terapkanRekon, batalkanTautanOtomatis, cariAlatKso } from "./repo/asetTetapRekon.js";
import { mirrorFreshness } from "./repo/mirror-health.js";
import { insertAuditEvent } from "./repo/audit.js";
import { salesCommand, SalesCommandError, runRekapKualitas, regionUntukScope } from "./repo/sales-command.js";
import { upsertDealsFromPlan, logReportToDeals, getPipeline, getPipelineReport, getPipelineLeaderboard, transitionStage, DealError, listPendingLosses, decideLoss, getDealTimeline, createDeal, updateDeal, deleteDeal, addDealNote, tambahOpsi, jadikanOpsiUtama } from "./repo/deal.js";
import { enqueueAmbiguous, listHitl, resolveHitl } from "./repo/hitl.js";
import { insertRekap, insertResume, getDigestHistory, getDigestInsights } from "./repo/digest.js";
import { getDashboardStats } from "./repo/stats.js";
import { getCustomers } from "./repo/customer.js";
import { listAccounts, getAccount, upsertAccountFields, createContact, updateContact, deleteContact, listOwnerCandidates } from "./repo/account.js";
import { timelineAkun } from "./repo/interaction.js";
import { listLeads, getLead, buatLeadWeb, updateLead, konversiLead, cariDuplikat, LeadError } from "./repo/lead.js";
import { PipError, addCheckin as addPipCheckin, addGoal as addPipGoal, addMilestone as addPipMilestone, decideMilestone as decidePipMilestone, getCase as getPipCase, getEmployeeJourney, getImprovement, listCases as listPipCases, setOutcome as setPipOutcome, startCase as startPipCase } from "./repo/pip.js";
import { OnboardingError, cancelCase as cancelOnboarding, createTemplate as createOnboardingTemplate, getCase as getOnboardingCase, listCandidates as listOnboardingCandidates, listCases as listOnboardingCases, listTemplates as listOnboardingTemplates, startCase as startOnboarding, updateItem as updateOnboardingItem, updateTemplate as updateOnboardingTemplate } from "./repo/onboarding.js";
import { MateriError, buatMateri, listMateri, ubahMateri, type BerkasMasuk } from "./repo/materi.js";
import { DriveError, driveSiap } from "./gdrive.js";
import { CnError, buatKontrak as buatKontrakCn, buatPengajuan as buatPengajuanCn, cariCustomer as cariCustomerCn, getPengajuan as getPengajuanCn, laporan as laporanCn, listFakturKandidat, listKontrak as listKontrakCn, listPengajuan as listPengajuanCn, peranCn, pindahStatus as pindahStatusCn, ubahStatusKontrakCn } from "./repo/cn.js";
import { CampaignError, buatKampanye, cariItem, detailKampanye, listKampanye, opsiBrand, ubahKampanye } from "./repo/campaign.js";
import { listDemoTrial, getDemoTrial, bukaDemoTrial, ubahDemoTrial, tutupDemoTrial, rekapKonversi, resolusiFaskes, dealTerlihat, DemoTrialError } from "./repo/demo-trial.js";
import {
  PermintaanError, analisa as ppAnalisa, cariSku as ppCariSku, catatPermintaan, listPermintaan, listReview as ppListReview,
  opsi as ppOpsi, putuskan as ppPutuskan, simpanKelompok as ppSimpanKelompok, ubahParam as ppUbahParam, ubahPermintaan, usulkan as ppUsulkan, bacaParam as ppBacaParam,
} from "./repo/permintaan-produk.js";
import { DoFakturError, listDoBelumFaktur, runRekapDoBelumFaktur, ubahAmbang as doFakturUbahAmbang } from "./repo/do-belum-faktur.js";
import { TutupBukuError, geserTutupBuku, ringkasTutupBuku, runTutupBukuCountdown } from "./repo/tutup-buku.js";
import { FakturisError, runCekFakturisDiam, runRekapFakturis, simpanLabelAkun, statusFakturis } from "./repo/fakturis-diam.js";
import { RevisiError, daftarRevisi, tutupManual } from "./repo/revisi-faktur.js";
import { CekError, buatCek, daftarCek, runCekHarian, ubahDraft, ubahStatus } from "./repo/cek-keluar.js";
import { ArsipError, bacaBerkasArsip, hapusArsip, listArsip, listBuku as arsipListBuku, simpanBuku as arsipSimpanBuku, ubahArsip, unggahArsip } from "./repo/arsip-dokumen.js";
import { bacaLampiran as hdBacaLampiran, buatProyek as hdBuatProyek, cariFaskes as hdCariFaskes, detailProyek as hdDetail, JENIS_SIMULASI as HD_JENIS_SIMULASI, listParam as hdListParam, listProyek as hdListProyek, listSimulasi as hdListSimulasi, majuTahap as hdMajuTahap, ProyekHdError, referensi as hdReferensi, ringkasan as hdRingkasan, simpanSimulasi as hdSimpanSimulasi, tambahCatatan as hdTambahCatatan, ubahParam as hdUbahParam, ubahProyek as hdUbahProyek, type JenisSimulasi as HdJenisSimulasi } from "./repo/proyek-hd.js";
import { buatOps as hdBuatOps, eksporXlsx as hdEksporXlsx, hapusOps as hdHapusOps, listOps as hdListOps, OPS as HD_OPS, opsProyek as hdOpsProyek, ringkasanOps as hdRingkasanOps, ubahOps as hdUbahOps } from "./repo/proyek-hd-ops.js";
import {
  PameranError, buatAcara as pmBuatAcara, daftarPublik as pmDaftarPublik, hapusPengunjung as pmHapusPengunjung, infoPublik as pmInfoPublik,
  jadikanDeal as pmJadikanDeal, kocokPemenang as pmKocok, listAcara as pmListAcara, listPengunjung as pmListPengunjung,
  listKabKota as pmListKabKota, ringkasLayar as pmRingkasLayar, listUndian as pmListUndian, ubahAcara as pmUbahAcara, ubahStatusUndian as pmUbahStatusUndian,
} from "./repo/pameran.js";
import { listPickupPlans, createPickupPlan, updatePickupPlan, deletePickupPlan, previewPreVisit, runPreVisitCheck, listKurirOptions, listSjOptions, resolveKurir, cekSj, SJ_WINDOW_DAYS, planSudahJalan } from "./repo/pickup-plan.js";
import {
  ingestInvoices,
  ingestAccurateWebhook,
  getAging,
  arAgingByCustomer,
  invoiceDetail,
  type InvoiceInput,
  type AccurateInvoice,
} from "./repo/ar.js";
import {
  runArWatch,
  runDistillationCascade,
  runCollectionDrafter,
  runPipelineAuthenticity,
  runAnomalyDetection,
  runSalesDocDrafter,
  runProductIntelligence,
  runSentimentExtraction,
  runSpiderNetwork,
  runExecutiveSynthesis,
  runCoachingSynthesis,
  runPeopleAnalytics,
} from "./repo/agents.js";
import {
  listCollectionDrafts,
  approveCollectionDraft,
  sendCollectionDraft,
  cancelCollectionDraft,
} from "./repo/collection.js";
import {
  listSalesDocs,
  approveSalesDoc,
  sendSalesDoc,
  cancelSalesDoc,
} from "./repo/salesdoc.js";
import {
  createSphDraft,
  getSphDetail,
  hodReviewSph,
  direkturSetujuiSph,
  confirmSphVariant,
  pelakuDariUser,
  getPengaturanSph,
  ubahPengaturanSph,
  ubahSyaratSph,
  kandidatPenandaTangan,
  setPenandaTanganSph,
  listSph,
  konteksSph,
  kontakWaSph,
} from "./repo/sph.js";
import { namaFileSph, sphPdf } from "./repo/sph-pdf.js";
import { getProductIntelligence } from "./repo/product.js";
import { listAnnotations } from "./repo/sentiment.js";
import { getNetworkInput, computeNetwork } from "./repo/network.js";
import { listBriefings } from "./repo/executive.js";
import {
  getWatchBoard, formatHodWatchWa, findMetricDef, upsertWatchMetric, deleteWatchMetric,
  type WatchStatus,
} from "./repo/watchpoint.js";
import {
  getWeeklyBoard, listWeeks, snapshotWeek, upsertWeeklyMetric, deleteWeeklyMetric,
  currentWeek, formatWeeklyHodWa,
} from "./repo/watchpoint-weekly.js";
import { buildWeeklyDeck, weeklyDeckFilename } from "./repo/watchpoint-pptx.js";
import { buildKsoWorkbook, ksoWorkbookFilename } from "./repo/kso-export-xlsx.js";
import {
  effectivePermissions, listFeatures, listGroups, getGroup, createGroup, updateGroup,
  deleteGroup, setPermissions, setMembers, copyPermissions, syncFeatures,
  type PermRow, type FeatureInput,
} from "./repo/rbac.js";
import { listTerritory, createTerritory, updateTerritory, deleteTerritory } from "./repo/territory.js";
import { listPricelist, upsertPricelist, publishPricelist, unpublishPricelist, deletePricelist, type PricelistInput } from "./repo/pricelist.js";
import { listSupplierEta, createSupplierEta, updateSupplierEta, deleteSupplierEta, validateSupplierEtaPatch, type SupplierEtaInput, type SupplierEtaUpdate, type SupplierEtaStatus } from "./repo/supplier-eta.js";
import {
  listItems as listPricebookItems, summary as pricebookSummary,
  outsideKeagenan, periodeList as pricebookPeriode,
  listSetup as listPricebookSetup, setupSummary as pricebookSetupSummary,
  updateSetupRow as updatePricebookSetupRow, publishSetup as publishPricebookSetup,
  unpublishSetup as unpublishPricebookSetup, listPublishedKeagenan,
  pratinjauMassalDiskon, terapkanMassalDiskon,
  type SetupPatch as PricebookSetupPatch,
} from "./repo/pricebook.js";
import { pricelistPdf } from "./repo/pricelist-pdf.js";
import { daftarKonversi as daftarHppKonversi, simpanKonversi as simpanHppKonversi, hapusKonversi as hapusHppKonversi, validasiKonversi as validasiHppKonversi } from "./repo/hpp-konversi.js";
import {
  taxonomy as klasifikasiTaxonomy, summary as klasifikasiSummary,
  listCodes as listKlasifikasiCodes, nextKode as nextKlasifikasiKode,
  createCode as createKlasifikasiCode, upsertNode as upsertKlasifikasiNode,
  deleteNode as deleteKlasifikasiNode, listReview as listKlasifikasiReview,
  setReviewStatus as setKlasifikasiReviewStatus,
  selesaikanReview as selesaikanKlasifikasiReview, subClassPilihan as klasifikasiSubClassPilihan,
  type CodeInput as KlasifikasiCodeInput, type NodeInput as KlasifikasiNodeInput,
  type Level as KlasifikasiLevel,
} from "./repo/klasifikasi.js";
import { master as ksoMaster } from "./repo/kso.js";
import { GalatHargaBeli, aksesHargaBeli, daftarHargaBeli, simpanHargaBeli } from "./repo/kso-harga-beli.js";
import { produktivitas as ksoProduktivitas, faskesDetail as ksoFaskesDetail } from "./repo/kso-produktivitas.js";
import { daftarAlat as ksoDaftarAlat } from "./repo/kso-alat.js";
import {
  riwayatFaskes as ksoRiwayatPenempatan, cariFaskes as ksoCariFaskes, bacaPindah as ksoBacaPindah,
  pindahkan as ksoPindahkan, batalkanPindah as ksoBatalkanPindah, PenempatanError,
  riwayatAlat as ksoRiwayatAlat,
} from "./repo/kso-penempatan.js";
import { listCoachingNotes } from "./repo/coaching.js";
import { getLatestCoachingNotes, computePeopleAnalytics } from "./repo/people.js";
import { AmTidakDikenalError, createVisit, getVisit, isVisitSort, listVisits, visitKpi, visitSummary } from "./repo/visit.js";
import { upsertDailyTodo, listTodos, markTodoReported, listTodosPaged, isTodoSort } from "./repo/todo.js";
import { upsertUser, listUsers, upsertTerritory, listTerritories, updateUserCabang, updateUserGolongan } from "./repo/master.js";
import { GOLONGAN, GOLONGAN_LABEL, TARGET_CUSTOMER_MINIMUM, isGolongan } from "./lib/npk-golongan.js";
import { listTargets, upsertTargets, listCabangTargets, upsertCabangTargets, listAmTargets, upsertAmTargets, listAmCandidates, deleteAmTarget } from "./repo/sales-target.js";
import {
  upsertHoliday,
  listHolidays,
  createLeave,
  listLeave,
  isOnLeave,
  detectLeave,
  deleteHoliday,
  deleteLeave,
  updateLeave,
  listPendingLeave,
  decidePendingLeave,
  getLeave,
} from "./repo/leave.js";
import { checkBackup, notifyLeaveBackupInBackground } from "./repo/leave-backup.js";
import {
  assignHod as assignOvertimeHod,
  createRule as createOvertimeRule,
  decideOvertime,
  deleteRule as deleteOvertimeRule,
  listOvertime,
  listRuleOptions as listOvertimeRuleOptions,
  listRules as listOvertimeRules,
  notifyApprover as notifyOvertimeApprover,
  setRuleAktif as setOvertimeRuleAktif,
} from "./repo/overtime.js";
import {
  createInstallation,
  listInstallations,
  getInstallationById,
  markPoControl,
  markSj,
  markTeknisiAssign,
  markTrainingDone,
  markBast,
  setSerialNumber,
  installationOptions,
  saranSnInstalasi,
} from "./repo/installation.js";
import { recordCompetitor, listCompetitor, competitorSummary } from "./repo/competitor.js";
import { kesehatanKso, runRekapKesehatanKso } from "./repo/kso-kesehatan.js";
import { suplaiKso, runRekapSuplaiKso } from "./repo/kso-suplai.js";
import { productScorecard } from "./repo/product-scorecard.js";
import { keaslianPipeline } from "./repo/pipeline-keaslian.js";
import { OrderError, daftarOrder, ubahStatusOrder } from "./repo/order-wa.js";
import { BonError, batalkanBon, buatBonGudang, cariSparepart, daftarBon, kandidatSj, rekonsiliasiBon, tautkanSjManual } from "./repo/bon-sparepart.js";
import { JadwalError, daftarFrekuensi, daftarIntervalPm, daftarWilayah, setIntervalAlat, setIntervalTipe, jadwalBulan, pratinjau as pratinjauJadwal, setFrekuensi, setWilayah, susunDraft, tambahManual, terbitkan, ubahBaris, bulanDepan } from "./repo/jadwal-teknisi.js";
import { IntelError, briefingFaskes, dominasiWilayah, setDominan } from "./repo/customer-intel.js";
import { ringkasPembayaran } from "./repo/pembayaran.js";
import {
  defaultRange,
  parseRange,
  reportSummary,
  reportPerOrang,
  reportCompliance,
  reportPerDivisi,
  reportPerCabang,
  reportPerHod,
  reportDailyTrend,
  reportDrilldown,
  reportDetailAll,
  reportRemindersPending,
  pushReminderToAm,
  reportCalendar,
  reportCalendarDay,
} from "./repo/plandash.js";
import { salesRange, reportRevenue, reportSalesAr, salesOverview, customersRevenue, customerMonthly, dormantCustomers, churnCustomers, targetPacing, reportSalesPerformance } from "./repo/sales.js";
import { streamRange, reportRevenueByStream } from "./repo/revenue-stream.js";
import { reportDisiplinAm } from "./repo/disiplin-am.js";
import { resolveScope } from "./repo/access-scope.js";
import { getRaportList, getRaportDetail } from "./repo/raport.js";
import { generateRaportNarrative, runRaportNarrative } from "./repo/raportnarrative.js";
import {
  analyticsOverview,
  analyticsPerAm,
  analyticsPerAmDrilldown,
  analyticsPerProduk,
  analyticsPerPengadaan,
  analyticsPerCabang,
  analyticsPerCustomer,
  analyticsTrending,
  getMyArAging,
} from "./repo/sales-analytics.js";
import { ecatalogWatch } from "./repo/ecatalog-watch.js";
import { listViews, saveView, deleteView, listAlerts, createAlert, deleteAlert, updateAlert, listAlertTargets } from "./repo/sales-analytics-config.js";
import { detailFakturXlsx } from "./repo/sales-analytics-detail-faktur.js";
import { execCommand, execAmRadar, execOutletMatrix, execDormantIntel, execKpiBaseline, execRotation, execGrowthLevers } from "./repo/exec-dashboard.js";
import { evaluateSalesAlerts } from "./repo/sales-analytics-alert-eval.js";
import { computeNpk, getNpkScores, getNpkDetail, currentPeriod, type Period } from "./repo/npk.js";
import { computeNpkAm, getNpkAmScores, getNpkAmDetail } from "./repo/npk-am.js";
import { hitungKpiBulan, terapkanKpiBulan } from "./repo/kpi-measure.js";
import {
  getInsentifSelf, getInsentifList, getInsentifDetail, setLeadType as setInsentifLeadType,
  listEffort as listInsentifEffort, setEffort as setInsentifEffort, periodeHppDefault,
  semuaAmBerTier,
  computePeriode as computeInsentifPeriode,
} from "./repo/insentif.js";
import {
  getApproval as getInsentifApproval, actApproval as actInsentifApproval,
  type AksiApproval,
} from "./repo/insentif-approval.js";
import { listHodOptions } from "./repo/master-hod.js";
import { listDepartments, listEmployees, getEmployee, getRaciMatrix, getMeasurements, saveMeasurements, getOkrOverview, getKpiCatalog, createEmployee, updateEmployee, deleteEmployee, activateRoster, EmployeeInputError, replaceEmployeeDetail, getVoiceAggregate, getHodResolution, getOrgReporting, populateHodKey, getHods, type MeasurementInput, type EmployeeWrite, type SpineDetail } from "./repo/employee-spine.js";
import { type AktorKlaim, listKlaim, getKlaim, updateKategori, decideKlaim, markDibayar, createKlaimManual, deleteKlaim } from "./repo/doc-klaim.js";
import {
  formatResume,
  ingestKoran,
  listAccount,
  listLine,
  buatDraftJikaLengkap,
  listResume,
  nyatakanNihil,
  listStatement,
  matriksKelengkapan,
  putuskanResume,
  ringkasanHarian,
  scanKonfirmasiResume,
  triageLine,
  updateAccount,
  wibDate,
} from "./repo/cashin.js";
import { upsertMembers, listMembers, upsertDigests, listDigest, digestStats, upsertPola, listPola, generateRekap, generateResume, type MonitorMemberInput, type DigestInput, type PolaInput } from "./repo/monitor.js";
import { runNotifTua } from "./repo/notiftua.js";
import { runInvoiceReminder, runOverdueRecap } from "./repo/faktur.js";
import { runDailySummary } from "./repo/dailysummary.js";
import { bacaTautan as bacaDailySummaryPublik } from "./repo/dailysummary-link.js";
import { runWeeklyReport } from "./repo/weeklyreport.js";
import { runDetectLeaveScan } from "./repo/detectleave.js";
import { runExtractCompetitor } from "./repo/extractcompetitor.js";
import { runWeekendBriefing } from "./repo/weekendbriefing.js";
import { getSeninBrief, listSeninBriefs, runSeninBrief } from "./repo/senin-brief.js";
import { namaFilePdf, seninBriefPdf } from "./repo/senin-brief-pdf.js";
import { namaFileTabelPdf, tabelPdf, tabelPdfGabungan } from "./repo/tabel-pdf.js";
import { adalahKeyLaporan, pratinjau as pratinjauLaporan, susunLaporan } from "./repo/report-library.js";
import { listDirekturInbox, runDirekturInbox } from "./repo/direktur-inbox.js";
import { bacaSalesAreaPublik, infografisSalesArea, runRingkasanSalesArea } from "./repo/sales-area-ringkasan.js";
import {
  DocTrackerError, getDocTracker, lepasFaktur, listDocTracker, isDocSort, parseHari as parseHariDoc, parseSoId, parseState,
  setDokumen, tautkanFaktur,
} from "./repo/doc-tracker.js";
import { bacaParamKuartal, getPmfScorecard } from "./repo/pmf-scorecard.js";
import { getSoPacing, runSoPacingAlert } from "./repo/so-pacing.js";
import { getBriefingMingguan, listBriefingMingguan, papanDasar, runWeeklyBriefing } from "./repo/weekly-briefing.js";
import { briefingMingguanPdf, namaFileBriefingPdf } from "./repo/weekly-briefing-pdf.js";
import { riwayatMetrik } from "./repo/weekly-briefing-angka.js";
import { isoWeekOf } from "./repo/watchpoint-week.js";
import { getLeadSource, getRetensi } from "./repo/kohort.js";
import { getRevenueArea } from "./repo/revenue-area.js";
import { biayaAreaSyncBusy, hitungUlangArea, syncBiayaArea } from "./repo/biaya-area-sync.js";
import {
  akunKso, bacaDokumen, buatKontrak, getKontrak, hapusDokumen, KontrakError, kelengkapanKontrak, listKontrak,
  MAKS_DOKUMEN, perpanjangKontrak, ubahKontrak, ubahStatusKontrak, unggahDokumen,
} from "./repo/kso-kontrak.js";
import { BuktiError, bacaBukti, daftarBukti, MAKS_BUKTI, unggahBukti } from "./repo/bukti-pembayaran.js";
import { GalatKso, berkasLampiran, berkasSph, daftarFilter, riwayatForum, daftarTab, detailRencana, isAksiKso, isFilterKso, isTabKso, jalankanAksi, tabBoleh } from "./repo/kso-komite.js";
import { bacaSusunan, simpanJabatan, simpanPemegang } from "./repo/kso-komite-susunan.js";
import { namaFileSphKso, sphKsoPdf } from "./repo/kso-sph-pdf.js";
import { aksesBottomLine, bacaBahanOtomatis, bacaBottomLine, bacaPortofolio, bacaReal, bacaRincianHargaBeli, simpanAngka, simpanBiayaOtomatis, simpanDukungan, simpanJenis, simpanKeputusan, simpanParameter } from "./repo/kso-komite-bottomline.js";
import { runPolaKomunikasi } from "./repo/polakomunikasi.js";
import {
  listWaGroups,
  setWaGroupCategory,
  setWaGroupPrefixCategory,
  isWaGroupCategory,
  setWaGroupName,
  GROUP_NAME_MAX,
} from "./repo/wagroup.js";
import { runRefreshMembers } from "./repo/listmembers.js";
import { runNotifQuota } from "./repo/notifquota.js";
import {
  listTenders as listLpseTenders,
  getTender as getLpseTender,
  createTender as createLpseTender,
  updateTender as updateLpseTender,
  advanceStatus as advanceLpseTenderStatus,
  getTenderTimeline as getLpseTenderTimeline,
  runLpseTenderReminder,
} from "./repo/lpse-tender.js";
import {
  upsertCustomers,
  upsertBranches,
  upsertItems,
  listMirror,
  listSalesOrders,
  listDeliveryOrders,
  salesOrderSummary,
  deliveryOrderSummary,
  isMirrorSort,
  listItemsPaged,
  isItemSort,
} from "./repo/accurateMirror.js";
import { listWarehouses, listStockBranch, stockBranchSummary, isStockSort } from "./repo/stock-branch.js";
import { picFormSummary, listSopLangkah, listRaciPosisi, picFormKelengkapan, listDivisi, koordinasiGraf, pohonPekerjaan, raciKaryawanPosisi, setTautanManual, hapusTautanManual } from "./repo/picform.js";
import { recordDelivery, recordEmail, recordAlert, listLogs } from "./repo/logs.js";
import { renderSalesDocHtml, renderBriefingHtml } from "./repo/exportdoc.js";
import { runHodDaily } from "./repo/hodreminder.js";
import {
  createReminder,
  updateReminder,
  deleteReminder,
  listReminders,
  runReminders,
  type ReminderMode,
} from "./repo/reminder.js";
import {
  ingestWaMessages,
  ingestOpenclawMessages,
  type WaMessageInput,
  type OpenclawRecord,
} from "./repo/wa.js";
import { aiBaseUrl, callAi, statistikDegradasiAi } from "./ai.js";
import { startScheduler, getScheduleStatus, jadwalTerdaftar } from "./scheduler.js";
import { statusJob } from "./repo/job-run.js";
import { petaLayanan } from "./repo/peta-layanan.js";
import { signJwt, verifyJwt } from "./auth.js";
import { gerbangAuth } from "./auth-gate.js";
import { verifyCredentials, createUser, countUsers, listAppUsers, setUserPassword, updateAppUser, deleteAppUser, getAppUserById, createUserFromRoster, generatePassword, changeOwnPassword, normalizeLoginRole, LOGIN_ROLES } from "./repo/users.js";
import { getKurirPerformaSummary } from "./repo/courier-performance.js";
import {
  createPrintSpec,
  listPrintSpecs,
  getPrintSpec,
  updatePrintSpec,
  deletePrintSpec,
  PrintSpecError,
  type PaperSize,
  type Orientation,
} from "./repo/print-spec.js";

import {
  listTeknisi,
  createTicket,
  listTickets,
  getTicketById,
  resolveTicket,
  assignTicketManual,
  listPesanMasuk,
  abaikanPesan,
  ticketDariPesan,
  listGrupSumber,
  tambahGrupSumber,
  hapusGrupSumber,
} from "./repo/serviceticket.js";
import {
  listInboundReceiving,
  getInboundReceiving,
  inboundReceivingSummary,
  inboundReceivingSyncState,
  updateInboundReceiving,
  deleteInboundReceiving,
  addInboundReceivingItem,
  updateInboundReceivingItem,
  deleteInboundReceivingItem,
  InboundReceivingError,
  type InboundReceivingUpdate,
  type InboundReceivingStatus,
  type InboundReceivingItemUpdate,
} from "./repo/inbound-receiving.js";
import {
  createDanaOps,
  listDanaOps,
  getDanaOps,
  updateDanaOps,
  deleteDanaOps,
  addDanaOpsItem,
  updateDanaOpsItem,
  deleteDanaOpsItem,
  DanaOpsError,
  type DanaOpsStatus,
  type DanaOpsInput,
  type DanaOpsUpdate,
  type DanaOpsItemInput,
  type DanaOpsItemUpdate,
} from "./repo/dana-ops.js";
import {
  KasStationError,
  type CakupanKas,
  bolehCabang as bolehKasCabang,
  cabangHarian as cabangKasHarian,
  cabangRekap as cabangKasRekap,
  cakupanKasStation,
  cekCabangTulis as cekKasCabangTulis,
  addTransaksi as addKasTransaksi,
  buatRekap as buatKasRekap,
  createHarian as createKasHarian,
  decideRekap as decideKasRekap,
  deleteHarian as deleteKasHarian,
  deleteTransaksi as deleteKasTransaksi,
  getHarian as getKasHarian,
  getRekap as getKasRekap,
  isMigrationPending as isKasMigrationPending,
  mengandungNul as kasMengandungNul,
  isNumericOverflow as isKasNumericOverflow,
  listCabang as listKasCabang,
  listHarian as listKasHarian,
  listRekap as listKasRekap,
  ringkasanStation as ringkasanKasStation,
  realisasiRekap as realisasiKasRekap,
  submitRekap as submitKasRekap,
  updateHarian as updateKasHarian,
  updateTransaksi as updateKasTransaksi,
} from "./repo/kas-station.js";
import {
  createSchedule,
  listSchedules,
  getScheduleById,
  listEligibleUnits,
  markDone,
} from "./repo/maintenance.js";
import {
  KalibrasiError,
  MAKS_SERTIFIKAT,
  bacaBerkasSertifikat,
  hapusSertifikat,
  listSertifikat,
  ubahSertifikat,
  unggahSertifikat,
} from "./repo/kalibrasi.js";
import {
  listAtkCategories,
  createAtkCategory,
  updateAtkCategory,
  deleteAtkCategory,
  listAtkSuppliers,
  createAtkSupplier,
  updateAtkSupplier,
  deleteAtkSupplier,
  listAtkItems,
  createAtkItem,
  updateAtkItem,
  deleteAtkItem,
  type AtkCategoryInput,
  type AtkCategoryUpdate,
  type AtkSupplierInput,
  type AtkSupplierUpdate,
  type AtkItemInput,
  type AtkItemUpdate,
  type AtkTransactionCategory,
} from "./repo/atk-master.js";
import {
  listAtkStockMovements,
  createAtkStockMovement,
  updateAtkStockMovement,
  deleteAtkStockMovement,
  listAtkStockLevels,
  AtkStockMovementError,
  type AtkStockMovementInput,
  type AtkStockMovementUpdate,
  type AtkMovementType,
} from "./repo/atk-stock.js";
import {
  createShipment,
  listShipments,
  getShipmentById,
  findActiveBySjNumber,
  markKirim as markShipmentKirim,
  markBast as markShipmentBast,
  markTerima as markShipmentTerima,
  markBukti as markShipmentBukti,
} from "./repo/shipment-tracking.js";

import {
  listAtkStockOpnames,
  createAtkStockOpname,
  updateAtkStockOpname,
  deleteAtkStockOpname,
  type AtkStockOpnameInput,
  type AtkStockOpnameUpdate,
} from "./repo/atk-stock-opname.js";

import {
  listStockBatch,
  stockBatchSummary,
  runEdWatch,
} from "./repo/stock-batch.js";

import {
  listProficiencyTests,
  getProficiencyTest,
  getProficiencyTestFile,
  createProficiencyTest,
  updateProficiencyTest,
  deleteProficiencyTest,
  rapikanProficiencyTest,
  type ProficiencyTestInput,
  type ProficiencyTestUpdate,
} from "./repo/proficiency-test.js";
import {
  listVehicles,
  getVehicleById,
  createVehicle,
  updateVehicle,
  listVehicleLogs,
  createVehicleLog,
  runVehicleAlerts,
} from "./repo/vehicle.js";
import {
  listCategories,
  createCategory,
  updateCategory,
  listAssets as listGaAssets,
  getAsset as getGaAsset,
  createAsset as createGaAsset,
  updateAsset as updateGaAsset,
  setAssetFile,
} from "./repo/ga-asset.js";
import {
  listVendors,
  getVendor,
  createVendor,
  updateVendor,
  deleteVendor,
  getVendorContract,
  createVendorContract,
  updateVendorContract,
  deleteVendorContract,
  type VendorPartnerInput,
  type VendorPartnerUpdate,
  type VendorContractInput,
  type VendorContractUpdate,
} from "./repo/vendor.js";
import {
  gaReportingRange,
  gaReportingSummary,
} from "./repo/ga-reporting.js";
import {
  assignAsset,
  returnAsset,
  transferAsset,
  relocateAsset,
  listRelocations,
  getAssetHistory,
} from "./repo/ga-asset-assignment.js";
import {
  listPurchaseOrders,
  isPurchaseOrderSort,
  purchaseOrderSummary,
  getPurchaseOrder,
  updatePurchaseOrder,
  deletePurchaseOrder,
  addPurchaseOrderItem,
  updatePurchaseOrderItem,
  deletePurchaseOrderItem,
  addPurchaseOrderReceipt,
  listPurchaseOrderReceipts,
  updatePurchaseOrderReceipt,
  deletePurchaseOrderReceipt,
  type PurchaseOrderUpdate,
  type PurchaseOrderItemInput,
  type PurchaseOrderItemUpdate,
  type PurchaseOrderReceiptInput,
  type PurchaseOrderReceiptUpdate,
  decidePurchaseOrderApproval,
  PurchaseOrderError,
  type ApproverRole, purchaseOrderSyncState } from "./repo/purchase-order.js";
import {
  listVendors as gaMaintenanceListVendors,
  createVendor as gaMaintenanceCreateVendor,
  updateVendor as gaMaintenanceUpdateVendor,
  listSchedules as gaMaintenanceListSchedules,
  getSchedule,
  createSchedule as gaMaintenanceCreateSchedule,
  updateSchedule,
  startSchedule,
  completeSchedule,
  approveSchedule,
  cancelSchedule,
} from "./repo/ga-maintenance.js";

import {
  listTeknisiCapacity,
  updateTeknisiCapacity,
  getReadinessBoard,
  createInstallSchedule,
  listInstallSchedule,
  updateScheduleStatus,
  createTeknisiReport,
  listTeknisiReports,
} from "./repo/readinessboard.js";
import { KinerjaError, bacaRentang, cakupanKinerja, daftarTeknisi, hariIniWib, jadwalTeknisi, kerjaTeknisi, ringkasKerja } from "./repo/kinerja-teknisi.js";
import { bacaKunci, daftarAlat, daftarAlatIdle, detailAlat, pathFotoTeknisi, RiwayatAlatError } from "./repo/riwayat-alat.js";
import {
  listCategories as listGaTicketCategories,
  createCategory as createGaTicketCategory,
  updateCategory as updateGaTicketCategory,
  deactivateCategory as deactivateGaTicketCategory,
  listTickets as listGaTickets,
  getTicket as getGaTicket,
  createTicket as createGaTicket,
  assignTicket as assignGaTicket,
  transitionTicket as transitionGaTicket,
  rateTicket as rateGaTicket,
  addComment as addGaTicketComment,
  getTicketTimeline as getGaTicketTimeline,
  runGaHelpdeskOverdueAlert,
} from "./repo/ga-helpdesk.js";
import { getGaAduanConfig, getGaAduanStatistik, runGaAduanScan, setGaAduanStaf } from "./repo/ga-aduan-wa.js";
import {
  createFundRequest,
  listFundRequests,
  getFundRequest,
  deleteFundRequest,
  decideFundRequestApproval,
  decideFundRequestViaEngine,
  listActiveHods,
  FundRequestError,
  type ApproverRole as FundRequestApproverRole,
  type FundRequestStatus,
} from "./repo/fund-request.js";
import {
  listAssetTags,
  createAssetTag,
  updateAssetTag,
  listAuditLog,
  recordAudit,
} from "./repo/asset-tag.js";
import {
  createApprovalRequest,
  lengkapiAtributRequest,
  listApprovalRequests,
  getApprovalRequest,
  listChainConfig,
  updateChainConfig,
  notifyCurrentStep,
  getAttachmentFile,
  decideFromDashboard,
  listAlur,
  listGrupAkses,
  updateAlur,
} from "./repo/approval.js";
import {
  listChainConfig as listAuditFindingChainConfig,
  updateChainConfigStep as updateAuditFindingChainConfigStep,
  listFindings as listAuditFindings,
  getFinding as getAuditFinding,
  createFinding as createAuditFinding,
  updateFinding as updateAuditFinding,
  startFinding as startAuditFinding,
  requestClosure as requestAuditFindingClosure,
  decideStep as decideAuditFindingStep,
  getApprovalRequest as getAuditFindingApprovalRequest,
  getActiveApprovalRequest as getActiveAuditFindingApprovalRequest,
  notifyCurrentStep as notifyAuditFindingCurrentStep,
} from "./repo/audit-finding.js";
import {
  generateSuggestions,
  listSuggestions,
  updateSuggestion,
  dismissSuggestion,
  listDokumen,
  submitDokumen,
  reviewDokumen,
  aktorDariUser,
  hitungUlangDokumen,
  tutupDokumen,
  listWilayahCabang,
  setWilayahCabang,
  listCabangGudang,
  setCabangGudang,
  rekapPurchasing,
  linkPoRekap,
  rekapXlsx,
  dokumenXlsx,
  listBrand,
  listBufferConfig,
  upsertBufferConfig,
  linkPurchaseOrder,
} from "./repo/forecast.js";
const app = new Hono();

// BUG-11/BUG-21 — parser kecil utk detail PostgresError bawaan (format bahasa
// Inggris standar libpq: "Key (kolom)=(nilai) already exists."/"is not present
// in table \"tbl\"."), dipakai supaya pesan 23505/23503 tak menempelkan sintaks
// SQL mentah ke user. Kalau formatnya tak cocok (mis. detail null di 23514),
// caller tetap fallback ke `err.detail` apa adanya.
function parsePgKeyDetail(detail?: string): { column?: string; value?: string; table?: string } {
  if (!detail) return {};
  // Grup kolom greedy (bukan `[^)]+`) — index case-insensitive (mis. BUG-14
  // `lower(name)`) menaruh tanda kurung DI DALAM nama kolomnya sendiri, jadi
  // `[^)]+` berhenti terlalu awal. Greedy + backtrack otomatis menemukan
  // `)=(` asli (paling kanan) di string sependek "Key (lower(name))=(...)".
  const m = detail.match(/^Key \((.+)\)=\((.*)\)\s+(?:already exists|is not present in table "([^"]+)")/);
  if (!m) return {};
  // lower(col) → tampilkan nama kolom aslinya, bukan sintaks SQL-nya.
  const column = m[1].match(/^lower\((.+)\)$/)?.[1] ?? m[1];
  return { column, value: m[2], table: m[3] };
}

// 22003 (numeric_value_out_of_range) detail-nya berbunyi "A field with
// precision P, scale S must round to an absolute value less than 10^N." —
// dihitung ulang jadi batas desimal yang bisa dibaca orang, bukan istilah SQL.
function parseNumericBound(detail?: string): string | null {
  const m = detail?.match(/precision (\d+), scale (\d+)/);
  if (!m) return null;
  const precision = Number(m[1]);
  const scale = Number(m[2]);
  const maxAbs = Math.pow(10, precision - scale) - Math.pow(10, -scale);
  return `maksimal ±${maxAbs}${scale > 0 ? ` (${scale} desimal)` : ""}`;
}

// Selalu balas JSON saat error / route tak ada — supaya BFF & client tak pernah
// dapat body kosong/HTML (penyebab "Unexpected end of JSON input" di klien).
app.onError((err, c) => {
  console.error("[api] unhandled:", err);
  // postgres.js melempar RangeError JS-native ini saat men-serialize parameter
  // bertipe date/timestamp dari string yang tak bisa di-parse (new Date(x)
  // lalu .toISOString() pada Invalid Date) — terjadi SEBELUM query sampai ke
  // Postgres, jadi bukan PostgresError (tak ada kode SQLSTATE). Ini kesalahan
  // input pengguna, bukan kegagalan server.
  if (err instanceof RangeError && err.message === "Invalid time value") {
    return c.json({ error: "Format tanggal tidak valid" }, 400);
  }
  // Constraint DB (unique/FK/check/numeric overflow) yg lolos dari validasi
  // app-layer sebelumnya bocor sbg PostgresError mentah (kode SQLSTATE, nama
  // constraint, dump baris) — bukan tanggung jawab repo satu-satu (banyak
  // repo tak translate ini sama sekali), jadi ditangkap generik di sini.
  // 23514 (check) sengaja TIDAK pakai `detail` — isinya "Failing row
  // contains (...)" alias dump seluruh kolom, bukan pesan yg bisa dibaca.
  if (err instanceof postgres.PostgresError) {
    switch (err.code) {
      case "23505": { // unique_violation
        const { column, value } = parsePgKeyDetail(err.detail);
        const detail = column && value ? `${column} "${value}" sudah ada` : (err.detail ?? "nilai ini sudah dipakai");
        return c.json({ error: `Data duplikat: ${detail}` }, 409);
      }
      case "23503": { // foreign_key_violation
        const { column, value, table } = parsePgKeyDetail(err.detail);
        const detail = column && value
          ? `${column} "${value}"${table ? ` tidak ditemukan di ${table}` : " tidak ditemukan"}`
          : (err.detail ?? "data terkait tidak ditemukan");
        return c.json({ error: `Referensi tidak valid: ${detail}` }, 400);
      }
      case "23514": // check_violation
        return c.json({ error: `Nilai tidak valid, melanggar aturan data (${err.constraint_name ?? "check constraint"})` }, 400);
      case "22003": { // numeric_value_out_of_range
        const bound = parseNumericBound(err.detail);
        return c.json({ error: `Angka di luar batas kolom${bound ? ` (${bound})` : `: ${err.detail ?? "nilai terlalu besar"}`}` }, 400);
      }
      case "22009": // invalid_time_zone_displacement_value — tanggal ekstrem
        // (mis. tahun 5 digit dari input date native browser) valid secara JS
        // Date tapi di luar jangkauan offset zona waktu yang Postgres terima.
        return c.json({ error: "Format tanggal tidak valid" }, 400);
      case "22P02": // invalid_text_representation — format salah (paling sering: id di path/body bukan UUID).
        // Pesan generik, TANPA err.message — pesan driver Postgres utk kasus ini
        // ("invalid input syntax for type uuid: \"...\"") membocorkan nilai input
        // mentah ke klien tanpa memberi konteks yang berguna (ditemukan QA
        // 2026-09-15 di /ga-maintenance/:id/approve, tapi berlaku ke semua rute
        // krn ditangani generik di sini).
        return c.json({ error: "Format data tidak valid — cek id/kode yang dikirim" }, 400);
      case "22001": // string_data_right_truncation — teks melebihi batas panjang kolom
        return c.json({ error: `Teks terlalu panjang untuk kolom ini: ${err.message}` }, 400);
      case "22008": // datetime_field_overflow — hasil kalkulasi tanggal (mis. interval bulan) di luar rentang valid
        return c.json({ error: "Tanggal di luar rentang yang valid — cek interval/durasi yang dimasukkan" }, 400);
    }
  }
  const msg = err instanceof Error ? err.message : "internal error";
  return c.json({ error: msg }, 500);
});
app.notFound((c) => c.json({ error: `route tak ada: ${c.req.method} ${c.req.path}` }, 404));

// Auth enforcement (opsional, default MATI). Saat AUTH_ENABLED=true, semua
// endpoint butuh otorisasi KECUALI: /health, /auth/*, /webhooks/* (punya
// secret sendiri). Diterima: x-service-token (BFF tepercaya) ATAU Bearer JWT
// role admin — identitas JWT dipaksa dari token (lihat auth-gate.ts).
const authEnabled = (): boolean => (process.env.AUTH_ENABLED ?? "").toLowerCase() === "true";
app.use("*", gerbangAuth({ enabled: authEnabled, serviceToken: () => process.env.API_SERVICE_TOKEN }));

app.get("/health", async (c) => {
  const db = isDbEnabled() ? (await pingDb()) ? "ok" : "down" : "disabled";
  // ai_degradasi: berapa kali services/ai membalas template karena LLM gagal
  // sejak proses ini hidup. Dipapar di sini supaya "AI diam-diam mati" bisa
  // dipantau dari luar, tanpa menunggu ada orang membaca log. 0 = sehat.
  return c.json({ status: "ok", service: "wrg-api", db, ai_degradasi: statistikDegradasiAi() });
});

// Kesegaran mirror Accurate. Sengaja BALIKAN 503 saat basi supaya bisa dipantau
// uptime-checker biasa tanpa parsing JSON — kegagalan sync itu senyap, tak ada
// yang error, angkanya cuma diam-diam kurang.
app.get("/health/mirror", async (c) => {
  const h = await mirrorFreshness();
  return c.json(h, h.ok ? 200 : 503);
});

// Status wiring gateway WA — TIDAK kirim pesan. ?probe=1 → cek konektivitas gateway.
app.get("/wa/preflight", async (c) => {
  const probe = c.req.query("probe") === "1" || c.req.query("probe") === "true";
  return c.json(await waPreflight(probe));
});

// ── Auth/session ──
app.post("/auth/login", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { email?: string; username?: string; identifier?: string; password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const ident = body.identifier || body.username || body.email;
  if (!ident || !body.password) return c.json({ error: "username & password wajib" }, 400);
  const user = await verifyCredentials(ident, body.password);
  if (!user) return c.json({ error: "kredensial salah" }, 401);
  const token = signJwt({ sub: user.id, email: user.email, role: user.role, name: user.name, title: user.title });
  return c.json({ token, user });
});

app.get("/auth/me", async (c) => {
  const authz = c.req.header("authorization") ?? "";
  const token = authz.startsWith("Bearer ") ? authz.slice(7) : "";
  const payload = token ? verifyJwt(token) : null;
  if (!payload) return c.json({ error: "unauthorized" }, 401);
  // Lampirkan izin efektif RBAC (grup + matriks per-fitur) — dipakai web utk
  // gate menu/aksi. Fallback ke role lama bila DB mati / belum ada keanggotaan.
  let superuser = false;
  let groups: { id: number; key: string; name: string }[] = [];
  let permissions: Record<string, unknown> = {};
  // rbac=true → matriks izin BENAR-BENAR terbaca dari DB, jadi `permissions`
  // kosong artinya "tanpa akses" (bukan "data izin tak tersedia"). Web butuh
  // pembeda ini: tanpa flag, user tanpa grup ikut kena fail-open hasPerms()
  // dan malah melihat seluruh menu (lihat apps/web/src/lib/perms.ts).
  let rbac = false;
  let am_id: string | null = null;
  let hod_key: string | null = null; // utk gate menu Raport & NPK Saya (HoD) di web
  let is_am = false;
  let is_hod = false;
  if (isDbEnabled() && payload.sub) {
    try {
      const eff = await effectivePermissions(String(payload.sub));
      superuser = eff.superuser; groups = eff.groups; permissions = eff.permissions; rbac = true;
    } catch { /* abaikan — pakai role lama */ }
    try {
      // Identitas karyawan (utk gate menu Raport & NPK Saya + scoping). scope.amOnly = AM
      // sejati; hod_key/cabangScope = HoD (lihat semua karyawan di menu List Raport).
      const scope = await resolveScope(String(payload.sub));
      am_id = scope.amId; hod_key = scope.hodKey ?? null;
      is_am = scope.amOnly; is_hod = !!scope.hodKey || !!(scope.cabangScope && scope.cabangScope.length);
    } catch { /* abaikan */ }
  }
  return c.json({
    user: {
      id: payload.sub, email: payload.email, role: payload.role,
      name: payload.name ?? null, title: payload.title ?? null,
      am_id, hod_key, is_am, is_hod,
      superuser, groups, permissions, rbac,
    },
  });
});

// ── HR Raport 360 (scorecard per karyawan) ──
// /raport/me = diri sendiri (identitas dari sesi via x-user-id, bukan param — cegah
// akses raport orang lain). /raport/list & /raport/:amId = admin/HoD.
app.get("/raport/me", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (!scope.amId) return c.json({ linked: false, message: "Akun belum tertaut ke karyawan (am_id)." });
  const r = await getRaportDetail(scope.amId, c.req.query("period") || undefined);
  if (!r.found) return c.json({ error: "not found" }, 404);
  return c.json({ linked: true, ...r });
});

app.get("/raport/list", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (scope.amOnly) return c.json({ error: "forbidden" }, 403); // AM murni tak boleh daftar semua
  return c.json(await getRaportList(c.req.query("period") || undefined));
});

app.get("/raport/:amId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const amId = c.req.param("amId");
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (scope.amOnly && scope.amId !== amId) return c.json({ error: "forbidden" }, 403);
  const r = await getRaportDetail(amId, c.req.query("period") || undefined);
  if (!r.found) return c.json({ error: "not found" }, 404);
  return c.json(r);
});

// Fase 3 — generate narasi AI raport (admin/superuser). Batch (test/manual) + per-orang.
app.post("/raport/narrative/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (!scope.superuser) return c.json({ error: "forbidden" }, 403);
  return c.json(await runRaportNarrative({ period: c.req.query("period") || undefined }));
});
app.post("/raport/:amId/narrative", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (!scope.superuser) return c.json({ error: "forbidden" }, 403);
  return c.json(await generateRaportNarrative(c.req.param("amId"), c.req.query("period") || undefined));
});

// Register ops: butuh x-service-token bila API_SERVICE_TOKEN di-set; atau saat
// belum ada user sama sekali (bootstrap admin pertama).
app.post("/auth/register", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const svc = process.env.API_SERVICE_TOKEN;
  const bootstrap = (await countUsers()) === 0;
  if (svc && c.req.header("x-service-token") !== svc && !bootstrap) {
    return c.json({ error: "forbidden" }, 403);
  }
  let body: { email?: string; password?: string; name?: string; role?: string; title?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.email || !body.password) return c.json({ error: "email & password wajib" }, 400);
  const role = normalizeLoginRole(body.role ?? "user");
  if (!role) return c.json({ error: `role harus salah satu: ${LOGIN_ROLES.join(", ")}` }, 400);
  const user = await createUser(body.email, body.password, body.name, role, body.title);
  return c.json({ user }, 201);
});

// Self change-password — verifikasi Bearer JWT (BUKAN service-token) untuk dapat id.
app.post("/auth/change-password", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const authz = c.req.header("authorization") ?? "";
  const claims = authz.startsWith("Bearer ") ? verifyJwt(authz.slice(7)) : null;
  if (!claims?.sub) return c.json({ error: "unauthorized" }, 401);
  let body: { current?: string; next?: string };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.current || !body.next || body.next.length < 6) return c.json({ error: "current & next (min 6) wajib" }, 400);
  const r = await changeOwnPassword(String(claims.sub), body.current, body.next);
  return c.json(r, r.ok ? 200 : 400);
});

// ── User Access (admin) — BFF tepercaya via service-token; role-guard di web ──
app.get("/admin/users", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ users: await listAppUsers() });
});

// Picker ringan (id+name+active saja, BUKAN admin-only) — dipakai F133
// (Assign/Transfer aset) & F137 (approve Finance fallback dev tanpa sesi)
// supaya staf non-admin bisa pilih user dari akun app_user tanpa perlu izin
// admin penuh spt /admin/users.
app.get("/app-users", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const activeOnly = c.req.query("all") !== "true";
  const users = (await listAppUsers())
    .filter((u) => !activeOnly || u.active)
    .map((u) => ({ id: u.id, name: u.name, active: u.active }));
  return c.json({ count: users.length, users });
});

// Pesan WA berisi kredensial akses (dipakai create + reset password).
function accessWaMsg(email: string, pw: string): string {
  const url = (process.env.WEB_PUBLIC_URL || "").replace(/\/$/, "");
  return `🔐 *Akses WRG OS*\nEmail: ${email}\nPassword: ${pw}\n${url ? `Login: ${url}/login\n` : ""}Mohon ganti password setelah login.`;
}
// Ringkas hasil gateway → mode + delivered. stub/dry-run = tidak benar-benar
// terkirim (walau sendViaWaGateway balikan sent:true), jadi delivered hanya true
// pada mode live yang sukses. Dipakai UI utk status jujur.
function waSummary(g: WaSendResult): { mode: "stub" | "dry-run" | "live"; delivered: boolean; error?: string } {
  const mode = g.stub ? "stub" : g.dryRun ? "dry-run" : "live";
  return { mode, delivered: mode === "live" && g.sent, error: g.error };
}

app.post("/admin/users", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { email?: string; password?: string; generate?: boolean; name?: string; role?: string; title?: string; wa_number?: string } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!b.email) return c.json({ error: "email wajib" }, 400);
  const pw = b.password || (b.generate !== false ? generatePassword() : "");
  if (!pw) return c.json({ error: "password atau generate wajib" }, 400);
  const role = normalizeLoginRole(b.role ?? "user");
  if (!role) return c.json({ error: `role harus salah satu: ${LOGIN_ROLES.join(", ")}` }, 400);
  const user = await createUser(b.email, pw, b.name, role, b.title);
  if (b.wa_number) await updateAppUser(user.id, { wa_number: b.wa_number });
  // Kirim password via WA bila nomor diisi (sebelumnya tak pernah dikirim).
  const wa = b.wa_number ? waSummary(await sendViaWaGateway(b.wa_number, accessWaMsg(b.email, pw))) : undefined;
  return c.json({ user, password: pw, wa }, 201); // password ditampilkan sekali ke admin
});

app.post("/admin/users/from-roster", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { am_id?: string; email?: string; role?: string } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!b.am_id || !b.email) return c.json({ error: "am_id & email wajib" }, 400);
  const role = normalizeLoginRole(b.role ?? "user");
  if (!role) return c.json({ error: `role harus salah satu: ${LOGIN_ROLES.join(", ")}` }, 400);
  const pw = generatePassword();
  const r = await createUserFromRoster(b.am_id, b.email, pw, role);
  return r.ok ? c.json({ user: r.user, password: pw }, 201) : c.json({ error: r.error }, 400);
});

app.patch("/admin/users/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { name?: string; role?: string; title?: string | null; active?: boolean; wa_number?: string | null; am_id?: string | null; hod_key?: string | null } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (b.role !== undefined) {
    const role = normalizeLoginRole(b.role);
    if (!role) return c.json({ error: `role harus salah satu: ${LOGIN_ROLES.join(", ")}` }, 400);
    b.role = role;
  }
  const u = await updateAppUser(c.req.param("id"), b);
  return u ? c.json({ user: u }) : c.json({ error: "user tak ditemukan" }, 404);
});

app.delete("/admin/users/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return (await deleteAppUser(c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "user tak ditemukan" }, 404);
});

// AM → Cabang (menu Admin). List AM (roster master_user) + opsi cabang dari
// hod_territory (WatchPoint). cabang menentukan region kartu Sales Performance.
app.get("/admin/am-cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const [users, territory] = await Promise.all([listUsers({ role: "AM" }), listTerritory()]);
  const cabangOptions = [...new Set(territory.map((t) => t.cabang))].sort((a, b) => a.localeCompare(b));
  return c.json({
    rows: users.map((u) => ({
      am_id: u.am_id, nama: u.nama, panggilan: u.panggilan, cabang: u.cabang, aktif: u.aktif,
      golongan: u.golongan,
      // Customer MINIMUM per golongan (SK Pasal 2.1) — konteks kelayakan naik
      // golongan. BUKAN penyebut aspek NPK Customer: itu memakai target program
      // per AM di menu Sales → Target (lihat catatan di lib/npk-golongan.ts).
      customer_minimum: TARGET_CUSTOMER_MINIMUM[u.golongan ?? "OSP"] ?? null,
    })),
    cabang_options: cabangOptions,
    golongan_options: GOLONGAN.map((g) => ({ key: g, label: GOLONGAN_LABEL[g], customer_minimum: TARGET_CUSTOMER_MINIMUM[g] })),
  });
});
// PUT menerima `cabang` dan/atau `golongan` — field yang TIDAK dikirim tidak
// disentuh (undefined ≠ null; null berarti "kosongkan").
app.put("/admin/am-cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { am_id?: string; cabang?: string | null; golongan?: string | null } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!b.am_id) return c.json({ error: "am_id wajib" }, 400);
  const amId = String(b.am_id);
  let updated = false;
  if (b.cabang !== undefined) {
    updated = (await updateUserCabang(amId, b.cabang ?? null)).updated || updated;
  }
  if (b.golongan !== undefined) {
    const g = b.golongan === null || b.golongan === "" ? null : String(b.golongan);
    if (g !== null && !isGolongan(g)) return c.json({ error: "golongan tidak valid" }, 400);
    updated = (await updateUserGolongan(amId, g)).updated || updated;
  }
  if (b.cabang === undefined && b.golongan === undefined) {
    return c.json({ error: "tak ada field yang diubah" }, 400);
  }
  return updated ? c.json({ updated }) : c.json({ error: "AM tak ditemukan" }, 404);
});

// Set/reset password. body {password?|generate, force?, send_wa?}. Return password (sekali) + status WA.
app.post("/admin/users/:id/password", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = c.req.param("id");
  let b: { password?: string; force?: boolean; send_wa?: boolean } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const pw = b.password || generatePassword();
  if (!(await setUserPassword(id, pw, b.force ?? false))) return c.json({ error: "user tak ditemukan" }, 404);
  let wa: ReturnType<typeof waSummary> | undefined;
  if (b.send_wa) {
    const u = await getAppUserById(id);
    if (u?.wa_number) wa = waSummary(await sendViaWaGateway(u.wa_number, accessWaMsg(u.email, pw)));
    else wa = { mode: "live", delivered: false, error: "nomor WA kosong" };
  }
  return c.json({ ok: true, password: pw, wa, wa_sent: wa?.delivered ?? false });
});

// ── Akses Grup (RBAC, admin) — role-guard di web BFF (requireAdmin) ──
app.get("/admin/access/features", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ features: await listFeatures() });
});

// Sync katalog fitur dari menu (upsert) — dipanggil web dgn daftar item menu.
app.post("/admin/access/features/sync", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { features?: FeatureInput[] } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!Array.isArray(b.features)) return c.json({ error: "features (array) wajib" }, 400);
  return c.json(await syncFeatures(b.features));
});

app.get("/admin/access/groups", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ groups: await listGroups() });
});

app.get("/admin/access/groups/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const g = await getGroup(Number(c.req.param("id")));
  return g ? c.json({ group: g }) : c.json({ error: "grup tak ditemukan" }, 404);
});

app.post("/admin/access/groups", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { name?: string; description?: string } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!b.name) return c.json({ error: "name wajib" }, 400);
  const r = await createGroup(b.name, b.description ?? null);
  return r.ok ? c.json({ id: r.id }, 201) : c.json({ error: r.error }, 409);
});

app.patch("/admin/access/groups/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { name?: string; description?: string | null } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const ok = await updateGroup(Number(c.req.param("id")), b);
  return ok ? c.json({ ok: true }) : c.json({ error: "grup tak ditemukan" }, 404);
});

app.delete("/admin/access/groups/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteGroup(Number(c.req.param("id")));
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 400);
});

app.put("/admin/access/groups/:id/permissions", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { permissions?: PermRow[] } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!Array.isArray(b.permissions)) return c.json({ error: "permissions (array) wajib" }, 400);
  const ok = await setPermissions(Number(c.req.param("id")), b.permissions);
  return ok ? c.json({ ok: true }) : c.json({ error: "grup tak ditemukan" }, 404);
});

app.put("/admin/access/groups/:id/members", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { userIds?: string[] } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  if (!Array.isArray(b.userIds)) return c.json({ error: "userIds (array) wajib" }, 400);
  const ok = await setMembers(Number(c.req.param("id")), b.userIds);
  return ok ? c.json({ ok: true }) : c.json({ error: "grup tak ditemukan" }, 404);
});

app.post("/admin/access/groups/:id/copy-from/:srcId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await copyPermissions(Number(c.req.param("srcId")), Number(c.req.param("id")));
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 400);
});

// Event ingestion (ADR-024). Body harus berupa EventEnvelope yang valid.
app.post("/events", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }

  if (!isEventEnvelope(body)) {
    return c.json(
      { error: "payload is not a valid EventEnvelope (ADR-024)" },
      422,
    );
  }

  const event: EventEnvelope = body;
  // Persist ke audit_log (Layer 2 Input) kalau DB tersambung; else echo saja.
  let auditId: string | null = null;
  if (isDbEnabled()) {
    try {
      auditId = await insertAuditEvent(event);
    } catch (e) {
      return c.json({ error: "gagal persist audit_log", detail: String(e) }, 500);
    }
  }
  return c.json(
    {
      accepted: true,
      event_id: event.event_id,
      type: event.type,
      correlation_id: event.correlation_id,
      audit_id: auditId,
      persisted: auditId !== null,
    },
    202,
  );
});

// Tier AI/data: forward ke services/ai (FastAPI). api = orkestrator domain yang
// meng-enrich data dari DB sebelum memanggil tier AI. Klien (aiBaseUrl/callAi)
// dipindah ke ./ai.js agar dipakai bersama repo/agents (A1 distillation cascade).

// Proxy generik ke services/ai untuk operasi AI/data passthrough.
async function forwardToAi(c: Context, aiPath: string): Promise<Response> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  try {
    const res = await fetch(`${aiBaseUrl()}${aiPath}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return new Response(text, {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return c.json({ error: "ai service unreachable" }, 502);
  }
}

// Window periode rekap dari jam+tanggal (default mundur N jam), bisa di-override.
function deriveWindow(
  tanggal?: string,
  jam?: string,
  hours = 5,
  ps?: string,
  pe?: string,
): { periodStart: string; periodEnd: string } {
  if (ps && pe) return { periodStart: ps, periodEnd: pe };
  const t = jam && /^\d{2}:\d{2}$/.test(jam) ? jam : "00:00";
  const base = tanggal ? new Date(`${tanggal}T${t}:00Z`) : new Date();
  const end = Number.isNaN(base.getTime()) ? new Date() : base;
  const start = new Date(end.getTime() - hours * 3600 * 1000);
  return { periodStart: start.toISOString(), periodEnd: end.toISOString() };
}

app.post("/daily-summary", (c) => forwardToAi(c, "/daily-summary"));
// 308: halaman detail Daily Summary /ds/<token> — PUBLIK (tanpa login, keputusan product owner 11 Nov 2026). Hanya
// dipanggil server Next (gatewayFetch + x-service-token); token acak 128-bit, berlaku 30 hari.
// 310: infografis Sales Area /sa/<token> — PUBLIK (tanpa login, keputusan user 12 Nov 2026, berlaku 2 hari).
// Hanya dipanggil server Next (gatewayFetch + x-service-token); token acak 128-bit per tanggal.
app.get("/sales-area-publik/:token", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await bacaSalesAreaPublik(c.req.param("token") ?? "");
    return d ? c.json(d) : c.json({ error: "Tautan tidak berlaku." }, 404);
  } catch (e) {
    console.error("[sales-area-publik]", e);
    return c.json({ error: "Gagal memuat Sales Area." }, 500);
  }
});
app.get("/daily-summary-publik/:token", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await bacaDailySummaryPublik(c.req.param("token") ?? "");
    return d ? c.json(d) : c.json({ error: "Tautan tidak berlaku." }, 404);
  } catch (e) {
    console.error("[daily-summary-publik]", e);
    return c.json({ error: "Gagal memuat Daily Summary." }, 500);
  }
});

app.post("/rekap", async (c) => {
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  let r;
  try {
    r = await callAi("/rekap", body);
  } catch {
    return c.json({ error: "ai service unreachable" }, 502);
  }
  if (r.status >= 400 || !isDbEnabled()) return c.json(r.data, r.status === 200 ? 200 : (r.status as 200));
  try {
    const { periodStart, periodEnd } = deriveWindow(
      body.tanggal as string | undefined,
      body.jam as string | undefined,
      5,
      body.period_start as string | undefined,
      body.period_end as string | undefined,
    );
    const digestId = await insertRekap({
      group_jid: (body.group_jid as string) ?? "_all",
      group_name: (body.group_name as string) ?? "WRG (agregat semua grup aktif)",
      period_start: periodStart,
      period_end: periodEnd,
      raw_output: String(r.data.rekap ?? ""),
      model_used: r.data.model as string | undefined,
    });
    return c.json({ ...r.data, persisted: true, digest_id: digestId });
  } catch (e) {
    return c.json({ ...r.data, persisted: false, persist_error: String(e) });
  }
});

app.post("/resume", async (c) => {
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  let r;
  try {
    r = await callAi("/resume", body);
  } catch {
    return c.json({ error: "ai service unreachable" }, 502);
  }
  if (r.status >= 400 || !isDbEnabled()) return c.json(r.data, r.status === 200 ? 200 : (r.status as 200));
  try {
    const digestId = await insertResume({
      period_date: (body.tanggal as string) ?? new Date().toISOString().slice(0, 10),
      period_type: (body.period_type as string) ?? "evening",
      raw_output: String(r.data.resume ?? ""),
      model_used: r.data.model as string | undefined,
    });
    return c.json({ ...r.data, persisted: true, digest_id: digestId });
  } catch (e) {
    return c.json({ ...r.data, persisted: false, persist_error: String(e) });
  }
});

// ── CRM parser domain (port legacy/crm wrg-plan / wrg-report) ──
// Pure parsing/normalisasi/klasifikasi. Persistensi ke PostgreSQL (INSERT
// sales_plan/activity_log) menyusul saat DB tersambung — endpoint ini balas
// struktur yang AKAN disimpan + (untuk report) hasil fuzzy-match ke plan.

app.post("/parse/plan", async (c) => {
  let body: { message?: string; now?: string; deadline?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (typeof body.message !== "string") {
    return c.json({ error: "body.message (string) wajib" }, 400);
  }
  return c.json(parsePlan(body.message, { now: body.now, deadline: body.deadline }));
});

app.post("/parse/report", async (c) => {
  let body: { message?: string; plans?: PlanCandidate[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (typeof body.message !== "string") {
    return c.json({ error: "body.message (string) wajib" }, 400);
  }
  const parsed = parseReport(body.message);
  const plans = body.plans ?? [];
  // Lampirkan fuzzy-match per item ke plan kandidat (sales_plan hari itu).
  const items = parsed.items.map((it) => ({
    ...it,
    match: matchCustomer(it.customer, plans),
  }));
  return c.json({ ...parsed, items });
});

// ── Domain action: parse + persist ke D1 (deal/spt_state_log) ──
// #PLAN → upsert deal pipeline; #REPORT → fuzzy-match deal + spt_state_log.
// Butuh DATABASE_URL + am_id. Tanpa DB → 503 (pakai /parse/* utk preview).

app.post("/plan", async (c) => {
  let body: { message?: string; am_id?: string; now?: string; deadline?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (typeof body.message !== "string") {
    return c.json({ error: "body.message (string) wajib" }, 400);
  }
  const parsed = parsePlan(body.message, { now: body.now, deadline: body.deadline });
  if (!isDbEnabled()) {
    return c.json({ ...parsed, persisted: false, note: "DATABASE_URL off — pakai /parse/plan utk preview" });
  }
  if (!body.am_id) return c.json({ error: "body.am_id wajib untuk persist" }, 400);
  if (parsed.customers.length === 0) return c.json({ ...parsed, persisted: false }, 400);
  try {
    const deals = await upsertDealsFromPlan(body.am_id, parsed.customers);
    return c.json({ ...parsed, persisted: true, deals }, 201);
  } catch (e) {
    return c.json({ error: "gagal persist deal", detail: String(e) }, 500);
  }
});

app.post("/report", async (c) => {
  let body: { message?: string; am_id?: string; to_stage?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (typeof body.message !== "string") {
    return c.json({ error: "body.message (string) wajib" }, 400);
  }
  const parsed = parseReport(body.message);
  if (!isDbEnabled()) {
    return c.json({ ...parsed, persisted: false, note: "DATABASE_URL off — pakai /parse/report utk preview" });
  }
  if (!body.am_id) return c.json({ error: "body.am_id wajib untuk persist" }, 400);
  const amId = body.am_id;
  const toStage = body.to_stage;
  try {
    const matched = await logReportToDeals(amId, parsed.items, toStage);
    // Match ambiguous → masuk HITL queue (gate D6), tidak auto-transisi.
    const items = [];
    for (const it of matched) {
      if (it.match.kind === "ambiguous") {
        const hitlId = await enqueueAmbiguous({
          amId,
          item: { customer: it.customer, hasil: it.hasil, next_action: it.next_action },
          candidates: it.match.candidates,
          toStage,
        });
        items.push({ ...it, hitl_id: hitlId });
      } else {
        items.push(it);
      }
    }
    return c.json({ mode: parsed.mode, tanggal: parsed.tanggal, errors: parsed.errors, persisted: true, items }, 201);
  } catch (e) {
    return c.json({ error: "gagal persist report", detail: String(e) }, 500);
  }
});

// ── Dashboard KPI read model ──
app.get("/stats", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const amId = c.req.query("am_id") || undefined;
  return c.json(await getDashboardStats(amId));
});

// ── Digest history (monitor rekap/resume tersimpan) ──
app.get("/digests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const limit = Math.min(Number(c.req.query("limit") ?? 20) || 20, 100);
  return c.json(await getDigestHistory(limit));
});

// Infografis Digest History — metadata (monitor_digest) + metrik konten (recompute).
app.get("/digests/stats", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const days = Number(c.req.query("days") ?? 30) || 30;
  return c.json(await getDigestInsights(days));
});

// ── AR Aging (D2): feeder Accurate + read model ──
app.post("/ar/invoices", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { invoices?: InvoiceInput[]; asof?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(body.invoices) || body.invoices.length === 0) {
    return c.json({ error: "body.invoices (array non-kosong) wajib" }, 400);
  }
  return c.json(await ingestInvoices(body.invoices, body.asof), 201);
});

// AR read model — ber-scope row-level (AM = AR atas namanya, HoD = cabang tim).
// Identitas dari header x-user-id yang diteruskan halaman/BFF web.
app.get("/ar/aging", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  return c.json(await getAging(c.req.query("bucket") || undefined, scope));
});

// F30 — AR aging per customer (breakdown 5 bucket + prioritas tagih). Read-only.
app.get("/ar/aging/by-customer", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await arAgingByCustomer(await resolveScope(c.req.header("x-user-id"))));
});

// Detail satu invoice (header + line item) by nomor invoice. Read-only.
// Di luar scope → 404, bukan 403: jangan bocorkan bahwa nomornya ada.
app.get("/ar/invoice/:no", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const no = c.req.param("no");
  if (!no) return c.json({ error: "no invoice wajib" }, 400);
  const r = await invoiceDetail(no, await resolveScope(c.req.header("x-user-id")));
  return c.json(r, r.ok ? 200 : 404);
});

// F91 — jalankan reminder jatuh tempo invoice manual (uji / kirim ulang).
// body: {dry_run?} → dry_run = susun digest tanpa kirim WA & tanpa menandai.
app.post("/ar/invoice-reminder/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(await runInvoiceReminder({ dryRun: body.dry_run }));
});

// F91 — rekap overdue mingguan ke Finance, manual (uji / kirim ulang).
// body: {dry_run?}. Tanpa dry_run, tetap sekali per minggu ISO (dedupe).
app.post("/ar/invoice-overdue-recap/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(await runOverdueRecap({ dryRun: body.dry_run }));
});

// Sync Accurate (puller, pengganti sync_accurate.sh). Read-only ke API Accurate
// → mirror accurate_* + refresh ar_aging. body: {days?, invoice_id?}.
app.post("/accurate/sync", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  // max_pages & skip_existing dipakai untuk BACKFILL riwayat pra-2026 (#1177):
  // batas halaman default (200 × 50 = 10.000 baris) lebih kecil dari isi
  // Accurate (11.302 faktur), jadi sapuan penuh butuh dinaikkan. Keduanya
  // opsional — tanpa mereka perilakunya sama persis seperti sebelumnya.
  let body: { days?: number; invoice_id?: number; max_pages?: number; skip_existing?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await syncAccurateInvoices({
    days: body.days,
    invoiceId: body.invoice_id,
    maxPages: body.max_pages,
    skipExisting: body.skip_existing,
  });
  return c.json(r, r.ok ? 200 : 502);
});

app.get("/accurate/sync/state", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ configured: accurateConfigured() });
});

// Sinkron master vendor Accurate → accurate_vendor (menu Suppliers).
app.post("/accurate/sync/vendors", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const r = await syncVendors();
  return c.json(r, r.ok ? 200 : 502);
});

// Sinkron master customer Accurate → accurate_customer (backfill nama yg kosong).
app.post("/accurate/sync/customers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const r = await syncCustomers();
  return c.json(r, r.ok ? 200 : 502);
});

// F34 — sinkron aset tetap Accurate → accurate_fixed_asset. Sapuan penuh
// ≈10 menit (1.394 detail), jadi TIDAK ditunggu: balas 202 lalu jalan di
// latar; hasilnya dibaca di GET /aset-tetap/ringkasan (blok `sync`).
app.post("/accurate/sync/fixed-assets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (fixedAssetSyncBusy()) return c.json({ ok: false, error: "sinkron aset tetap sedang berjalan" }, 409);
  void syncFixedAssets()
    .then((r) => console.log(`[accurate-sync] fixed-asset manual: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[accurate-sync] fixed-asset manual gagal:", e));
  return c.json({ ok: true, started: true }, 202);
});

// #1840 — segarkan ulang semua faktur OPEN yang basi (status lunas / sisa tagihan).
// ±1.900 detail.do (≈10 menit) → 202 lalu jalan di latar; hasil di accurate_sync_state
// entity 'sales-invoice-open'. Body opsional { stale_hours, max_calls, max_hilang }.
// Faktur yang sudah dihapus di Accurate dipindah ke accurate_invoice_hilang (migrasi 243).
app.post("/accurate/sync/open-invoices", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (openRefreshBusy()) return c.json({ ok: false, error: "penyegaran faktur OPEN sedang berjalan" }, 409);
  let body: { stale_hours?: number; max_calls?: number; max_hilang?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  void refreshOpenInvoices({ staleHours: body.stale_hours, maxCalls: body.max_calls, maxHilang: body.max_hilang })
    .then((r) => console.log(`[accurate-sync] open-invoices manual: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[accurate-sync] open-invoices manual gagal:", e));
  return c.json({ ok: true, started: true }, 202);
});

// F13 (205) — cermin PO Accurate → purchase_order (source='accurate'). Sinkron
// pertama ±1.100 detail (beberapa menit), jadi balas 202 lalu jalan di latar;
// hasilnya di GET /purchase-orders/sync-status. ?full=1 = abaikan watermark.
app.post("/accurate/sync/purchase-orders", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (purchaseOrderSyncBusy()) return c.json({ ok: false, error: "sinkron PO sedang berjalan" }, 409);
  const full = c.req.query("full") === "1";
  void syncPurchaseOrders({ full })
    .then((r) => console.log(`[accurate-sync] purchase-order manual: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[accurate-sync] purchase-order manual gagal:", e));
  return c.json({ ok: true, started: true }, 202);
});

// F36 (206) — Penerimaan Barang Accurate → checklist inbound. Latar (202),
// hasil di GET /inbound-receiving/sync-status. ?full=1 = abaikan watermark.
app.post("/accurate/sync/receive-items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (receiveItemSyncBusy()) return c.json({ ok: false, error: "sinkron penerimaan barang sedang berjalan" }, 409);
  const full = c.req.query("full") === "1";
  void syncReceiveItems({ full })
    .then((r) => console.log(`[accurate-sync] receive-item manual: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[accurate-sync] receive-item manual gagal:", e));
  return c.json({ ok: true, started: true }, 202);
});

// F152 (240) — Faktur Pembelian Accurate → cermin 3-way match. Latar (202); hasil di
// GET /ap/three-way (field `sinkron`). ?full=1 = abaikan watermark.
app.post("/accurate/sync/purchase-invoices", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (purchaseInvoiceSyncBusy()) return c.json({ ok: false, error: "sinkron faktur pembelian sedang berjalan" }, 409);
  const full = c.req.query("full") === "1";
  void syncPurchaseInvoices({ full })
    .then((r) => console.log(`[accurate-sync] purchase-invoice manual: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[accurate-sync] purchase-invoice manual gagal:", e));
  return c.json({ ok: true, started: true }, 202);
});

// F172 (330) — riwayat faktur pembelian SEBELUM cakupan F152 → bahan HPP rata-rata beli 12 bulan (harga_beli_rata_v).
// Latar (202); hasil di accurate_sync_state entity 'purchase-invoice-riwayat'. ?bulan=N (1–24, default 12).
app.post("/accurate/sync/purchase-invoice-riwayat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (riwayatBeliSyncBusy()) return c.json({ ok: false, error: "sinkron riwayat faktur pembelian sedang berjalan" }, 409);
  const b = Number(c.req.query("bulan") ?? 12);
  const bulan = Number.isInteger(b) && b >= 1 && b <= 24 ? b : 12;
  void syncPurchaseInvoiceRiwayat({ bulan })
    .then((r) => console.log(`[accurate-sync] purchase-invoice riwayat: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[accurate-sync] purchase-invoice riwayat gagal:", e));
  return c.json({ ok: true, started: true, bulan }, 202);
});

// Sinkron full katalog item + stok Accurate → accurate_item (menu Inventory & Products).
app.post("/accurate/sync/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const r = await syncItems();
  return c.json(r, r.ok ? 200 : 502);
});

// Detail satu vendor (on-demand) utk rincian Suppliers.
app.get("/accurate/vendors/:id/detail", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const id = Number(c.req.param("id"));
  if (!id) return c.json({ error: "id invalid" }, 400);
  const r = await getVendorDetail(id);
  return c.json(r, r.ok ? 200 : 502);
});

// Sinkron sales-order terbaru Accurate → accurate_sales_order (menu Orders). ?pages=N (default 5).
app.post("/accurate/sync/orders", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const pages = Math.min(Math.max(Number(c.req.query("pages")) || 5, 1), 120);
  const r = await syncSalesOrders({ maxPages: pages });
  return c.json(r, r.ok ? 200 : 502);
});

// Baris produk satu sales-order (on-demand dari Accurate detail.do).
app.get("/accurate/sales-orders/:id/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const id = Number(c.req.param("id"));
  if (!id) return c.json({ error: "id invalid" }, 400);
  const r = await getSalesOrderItems(id);
  return c.json(r, r.ok ? 200 : 502);
});

// List sales-order (recent-first) utk menu Orders.
// Ringkasan agregat SO (total, bulan ini, customer unik, nilai, per-bulan).
// Didaftarkan SEBELUM rute daftar biar literal menang, dan dihitung di SQL atas
// SELURUH mirror — bukan dari baris yang kebetulan ter-fetch halaman.
app.get("/accurate/sales-orders/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await salesOrderSummary());
});

app.get("/accurate/sales-orders", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const { rows, total, limit, offset } = await listSalesOrders({
    q: q.q || undefined,
    from: q.from || undefined,
    to: q.to || undefined,
    sort: isMirrorSort(q.sort) ? q.sort : undefined,
    dir: q.dir === "asc" ? "asc" : "desc",
    limit: q.limit ? Number(q.limit) : undefined,
    offset: q.offset ? Number(q.offset) : undefined,
  });
  return c.json({ entity: "sales-orders", count: rows.length, total_rows: total, limit, offset, rows });
});

// Sinkron delivery-order terbaru Accurate → accurate_delivery_order (menu Shipments). ?pages=N (default 5).
app.post("/accurate/sync/shipments", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const pages = Math.min(Math.max(Number(c.req.query("pages")) || 5, 1), 120);
  const r = await syncDeliveryOrders({ maxPages: pages });
  return c.json(r, r.ok ? 200 : 502);
});

// Backfill baris item SO/DO ke mirror (dasar fill rate F76). Berbatas per
// pemanggilan — `pending` di balikan = sisa dokumen sebenarnya di dalam jendela
// `days` (count penuh, tidak dibatasi `limit`), panggil ulang sampai 0.
// ?kind=so|do (default keduanya), ?limit= dokumen/panggilan, ?days= jendela tanggal.
app.post("/accurate/sync/doc-items", async (c) => {
  // Validasi bentuk permintaan DULU: parameter salah harus 400 apa pun status
  // kredensial, kalau tidak pemanggil dapat 503 yang menyesatkan.
  const kind = (c.req.query("kind") ?? "").trim().toLowerCase();
  if (kind && kind !== "so" && kind !== "do") return c.json({ error: "kind harus so|do" }, 400);
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 150, 1), 1000);
  const sinceDays = Math.min(Math.max(Number(c.req.query("days")) || 120, 1), 1095);
  const out: Record<string, unknown> = {};
  if (kind !== "do") out.salesOrders = await syncSalesOrderItems({ limit, sinceDays });
  if (kind !== "so") out.deliveryOrders = await syncDeliveryOrderItems({ limit, sinceDays });
  const ok = Object.values(out).every((v) => (v as { ok: boolean }).ok);
  return c.json(out, ok ? 200 : 502);
});

// F37 (#836) — sapuan stok per gudang. BERBATAS per panggilan (default 600
// SKU) dan melanjutkan dari yang paling lama tak tersegarkan, jadi memanggil
// berulang-ulang aman dan itu memang cara menghabiskan backlog ±5.900 SKU.
// `pending` di balikan = sisa SKU yang BELUM PERNAH ditarik sama sekali.
app.post("/accurate/sync/stock-branch", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 600, 1), 6000);
  const r = await syncItemStockBranch({ limit });
  return c.json(r, r.ok ? 200 : 502);
});

// Baris produk satu surat jalan (on-demand dari Accurate detail.do).
app.get("/accurate/shipments/:id/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  const id = Number(c.req.param("id"));
  if (!id) return c.json({ error: "id invalid" }, 400);
  const r = await getDeliveryOrderItems(id);
  return c.json(r, r.ok ? 200 : 502);
});

// List delivery-order (recent-first) utk menu Shipments.
// Ringkasan agregat DO — lihat catatan di /accurate/sales-orders/summary.
app.get("/accurate/shipments/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await deliveryOrderSummary());
});

app.get("/accurate/shipments", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const { rows, total, limit, offset } = await listDeliveryOrders({
    q: q.q || undefined,
    from: q.from || undefined,
    to: q.to || undefined,
    sort: isMirrorSort(q.sort) ? q.sort : undefined,
    dir: q.dir === "asc" ? "asc" : "desc",
    limit: q.limit ? Number(q.limit) : undefined,
    offset: q.offset ? Number(q.offset) : undefined,
  });
  return c.json({ entity: "shipments", count: rows.length, total_rows: total, limit, offset, rows });
});

// AR (piutang) per customer / cabang / sales — dari accurate_invoice OPEN.
app.get("/ar/sales", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  return c.json(await reportSalesAr(c.req.query("from") || undefined, c.req.query("to") || undefined, scope));
});

// ── WRG Monitor: direktori member WA (port wrg-monitor) ──
app.get("/monitor/members", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const members = await listMembers();
  return c.json({ count: members.length, members });
});

app.post("/monitor/members", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { members?: MonitorMemberInput[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(body.members) || body.members.length === 0) {
    return c.json({ error: "body.members (array non-kosong) wajib" }, 400);
  }
  return c.json({ upserted: await upsertMembers(body.members) }, 201);
});

app.get("/monitor/rekap", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listDigest("rekap", c.req.query("date") || undefined));
});

app.get("/monitor/resume", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listDigest("resume", c.req.query("date") || undefined));
});

// Infografis rekap/resume — agregasi aktivitas WA (KPI + chart) untuk satu tanggal.
app.get("/monitor/stats", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const date = c.req.query("date");
  if (!date) return c.json({ error: "query date (YYYY-MM-DD) wajib" }, 400);
  return c.json(await digestStats(date));
});

app.post("/monitor/digests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { digests?: DigestInput[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(body.digests) || body.digests.length === 0) {
    return c.json({ error: "body.digests (array non-kosong) wajib" }, 400);
  }
  return c.json({ upserted: await upsertDigests(body.digests) }, 201);
});

app.get("/monitor/pola", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listPola(c.req.query("jid") || undefined));
});

// Registri grup WA + kategori (principal/internal/customer) — dipakai galeri
// Pola Komunikasi buat filter. Daftar = monitor_pola UNION wa_message ('%@g.us'),
// jadi grup bertraffic rendah (belum punya profil pola) juga ikut terdaftar.
app.get("/monitor/groups", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ groups: await listWaGroups() });
});

// Set kategori dan/atau catatan satu grup.
// body: {group_jid, category: principal|internal|customer|null, note?}.
// category null/"" → kosongkan kategori. `note` HILANG dari body → catatan lama
// dibiarkan; note null/"" → catatan dikosongkan. Grup tanpa kategori tetap boleh
// punya catatan (buat grup ambigu yang kategorinya ditulis manual nanti).
// Gate admin ada di layer WEB (apps/web .../monitor/groups/category requireAdmin).
const NOTE_MAX = 500;
app.post("/monitor/groups/category", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { group_jid?: string; name_prefix?: string; category?: string | null; note?: string | null } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const jid = (body.group_jid || "").trim();
  const prefix = (body.name_prefix || "").trim();
  if (!jid && !prefix) return c.json({ error: "body.group_jid atau body.name_prefix wajib" }, 400);
  // "note" ada di body tapi null/"" = perintah mengosongkan; tak ada = jangan diutak-atik.
  const hasNote = Object.prototype.hasOwnProperty.call(body, "note");
  const note = hasNote ? String(body.note ?? "") : undefined;
  if (note !== undefined && note.length > NOTE_MAX) {
    return c.json({ error: `note maksimal ${NOTE_MAX} karakter` }, 400);
  }
  const raw = body.category ? String(body.category) : "";
  if (raw && !isWaGroupCategory(raw)) {
    return c.json({ error: "category harus principal|internal|customer atau null" }, 400);
  }
  const cat = raw && isWaGroupCategory(raw) ? raw : null;
  // name_prefix → pra-daftar (grup belum pernah kirim pesan, JID belum diketahui).
  if (!jid) return c.json(await setWaGroupPrefixCategory(prefix, cat, note));
  return c.json(await setWaGroupCategory(jid, cat, note));
});

// Set/hapus nama manual satu grup — untuk grup yang tak punya subject di openclaw
// (kartunya tampil sebagai JID angka). body: {group_jid, name: string|null};
// name ""/null → hapus. Subject openclaw tetap menang di tampilan.
// Gate admin ada di layer WEB (apps/web .../monitor/groups/name requireAdmin).
app.post("/monitor/groups/name", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { group_jid?: string; name?: string | null } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const jid = (body.group_jid || "").trim();
  if (!jid.endsWith("@g.us")) return c.json({ error: "body.group_jid (…@g.us) wajib" }, 400);
  const name = body.name == null ? null : String(body.name);
  if (name && name.trim().length > GROUP_NAME_MAX) {
    return c.json({ error: `nama maksimal ${GROUP_NAME_MAX} karakter` }, 400);
  }
  return c.json(await setWaGroupName(jid, name));
});

// Generate rekap/resume via services/ai dari wa_message (generate-only — TIDAK
// kirim WA, tak mengganggu cron wrg-monitor lama). Trigger manual dari UI.
const wibJam = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(11, 16);
app.post("/monitor/rekap/generate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { date?: string; jam?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const date = body.date || defaultRange().today;
  const r = await generateRekap(date, body.jam || wibJam());
  return c.json(r, r.stored ? 200 : 502);
});
app.post("/monitor/resume/generate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { date?: string; jam?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const date = body.date || defaultRange().today;
  const r = await generateResume(date, body.jam || wibJam());
  return c.json(r, r.stored ? 200 : 502);
});

// Notif item TUA (port notif_tua.sh) — kirim item OUTSTANDING TUA dari resume
// terbaru ke NOTIF_TUA_TARGET. body: {dry_run?, target?}. dry_run → payload saja.
app.post("/notif/tua", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; target?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runNotifTua({ dryRun: body.dry_run, target: body.target });
  return c.json(r);
});

// Daily Summary (port wrg-daily.sh daily_summary) — ringkasan harian AI ke grup.
// body: {dry_run?, target?}. dry_run → generate + simpan, TANPA kirim WA.
app.post("/daily-summary/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; target?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runDailySummary({ dryRun: body.dry_run, target: body.target });
  return c.json(r);
});

// Weekly Report (port cron_weekly_report.sh) — KPI minggu kerja lalu ke grup.
// body: {dry_run?, target?, from?, to?}. dry_run → susun + simpan, TANPA kirim.
app.post("/weekly-report/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; target?: string; from?: string; to?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runWeeklyReport({ dryRun: body.dry_run, target: body.target, from: body.from, to: body.to });
  return c.json(r);
});

// detect_leave (port detect_leave.sh) — scan grup HRD: deteksi izin/cuti + approval.
// body: {dry_run?}. dry_run → scan + LLM, TANPA insert pending/kirim/approve.
app.post("/detect-leave/scan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runDetectLeaveScan({ dryRun: body.dry_run });
  return c.json(r);
});

// extract_competitor (port extract_competitor.sh) — LLM ekstrak sebutan kompetitor
// dari activity_log → competitor_intel. body: {dry_run?, limit?, backfill_days?}.
app.post("/extract-competitor/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; limit?: number; backfill_days?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runExtractCompetitor({ dryRun: body.dry_run, limit: body.limit, backfillDays: body.backfill_days });
  return c.json(r);
});

// briefing_weekend (port briefing_weekend.sh) — briefing direktur dari resume 7 hari.
// body: {dry_run?}. GENERATE-ONLY (simpan monitor_digest kind='briefing', tanpa WA).
app.post("/weekend-briefing/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runWeekendBriefing({ dryRun: body.dry_run });
  return c.json(r);
});

// pola_komunikasi (port pola_komunikasi.sh) — profil pola per-grup → monitor_pola.
// body: {dry_run?, window_days?, min_messages?}. GENERATE-ONLY (tanpa WA).
app.post("/pola/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; window_days?: number; min_messages?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runPolaKomunikasi({ dryRun: body.dry_run, windowDays: body.window_days, minMessages: body.min_messages });
  return c.json(r);
});

// list_members (port list_members.sh, pragmatis) — sync roster master_user → monitor_member.
// body: {dry_run?}. Tanpa WA/LLM.
app.post("/members/sync", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runRefreshMembers({ dryRun: body.dry_run });
  return c.json(r);
});

// notif_quota (port notif_quota.sh) — probe OpenRouter, alert owner bila key/limit bermasalah.
// body: {dry_run?, force?}.
app.post("/notif/quota", async (c) => {
  let body: { dry_run?: boolean; force?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runNotifQuota({ dryRun: body.dry_run, force: body.force });
  return c.json(r);
});

app.post("/monitor/pola", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { pola?: PolaInput[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(body.pola) || body.pola.length === 0) {
    return c.json({ error: "body.pola (array non-kosong) wajib" }, 400);
  }
  return c.json({ upserted: await upsertPola(body.pola) }, 201);
});

// Webhook Accurate → ar_aging_mv. Menerima invoice Accurate (single | array |
// {d} | {data} | {invoices}). Upsert idempoten by customer_id+invoice_no.
// Jika ACCURATE_WEBHOOK_SECRET di-set, header x-accurate-secret wajib cocok.
app.post("/webhooks/accurate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const secret = process.env.ACCURATE_WEBHOOK_SECRET;
  if (secret && c.req.header("x-accurate-secret") !== secret) {
    return c.json({ error: "unauthorized" }, 401);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  // Normalisasi ke array objek invoice Accurate.
  let records: AccurateInvoice[];
  if (Array.isArray(body)) records = body as AccurateInvoice[];
  else if (body && typeof body === "object") {
    const b = body as { d?: unknown; data?: unknown; invoices?: unknown };
    if (Array.isArray(b.invoices)) records = b.invoices as AccurateInvoice[];
    else if (Array.isArray(b.data)) records = b.data as AccurateInvoice[];
    else if (b.data && typeof b.data === "object") records = [b.data as AccurateInvoice];
    else if (b.d && typeof b.d === "object") records = [b.d as AccurateInvoice];
    else records = [body as AccurateInvoice]; // single invoice object
  } else {
    return c.json({ error: "payload tidak dikenali" }, 400);
  }
  if (records.length === 0) return c.json({ ingested: 0, skipped: 0 });
  const asof = c.req.query("asof") || undefined;
  return c.json(await ingestAccurateWebhook(records, asof), 201);
});

// A2 AR Aging Watch agent — analisis ar_aging_mv + log ke audit_log (D6).
app.post("/agents/a2/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runArWatch(), 201);
});

// A3 Sari Collection Drafter — draft pesan penagihan invoice overdue (D2).
// Body opsional: { draft_type: whatsapp|email|formal_letter, limit }.
app.post("/agents/a3/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { draft_type?: string; limit?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional — default: whatsapp, limit 10.
  }
  const r = await runCollectionDrafter({ draftType: body.draft_type, limit: body.limit });
  return c.json(r, r.drafted ? 201 : 200);
});

// A4 Pipeline Authenticity — audit keaslian pipeline, eskalasi kritis ke HITL (D1).
app.post("/agents/a4/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runPipelineAuthenticity(), 201);
});

// A5 Anomaly Detection — outlier numerik lintas-domain, eskalasi kritis ke HITL.
app.post("/agents/a5/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runAnomalyDetection(), 201);
});

// A6 Sales Doc Drafter — draft dokumen penjualan (D1). Body opsional:
// { deal_id, doc_type: sph|offering_letter|presentation|mou, limit }.
app.post("/agents/a6/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { deal_id?: string; doc_type?: string; limit?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional — default: batch, limit 5.
  }
  const r = await runSalesDocDrafter({
    dealId: body.deal_id,
    docType: body.doc_type,
    limit: body.limit,
  });
  return c.json(r, r.drafted ? 201 : 200);
});

// Read model dokumen penjualan (status: draft|approved|sent|canceled).
app.get("/sales/docs", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const docs = await listSalesDocs(c.req.query("status") || undefined);
  return c.json({ count: docs.length, docs });
});

// Siklus kirim A6 (aksi manusia, Layer 5): approve → send → (atau cancel).
// Gerbang izin (edit /sales-docs) di BFF; BFF menimpa approver_id dgn pelaku
// sesi + meneruskan x-user-id. Pelaku dari x-user-id menang atas body.
app.post("/sales/docs/:id/approve", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { approver_id?: string; penanda_tangan_user_id?: string; penanda_tangan_jabatan?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  // SPH: pilihan penanda tangan (opsional, default approver) — divalidasi
  // terhadap daftar kandidat di finalisasiSph, bukan dipercaya mentah.
  const r = await approveSalesDoc(c.req.param("id"), pelaku?.nama ?? body.approver_id, pelaku, {
    userId: body.penanda_tangan_user_id,
    jabatan: body.penanda_tangan_jabatan,
  });
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

app.post("/sales/docs/:id/send", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { to?: string; approver_id?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.to) return c.json({ error: "body.to (tujuan) wajib" }, 400);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  const r = await sendSalesDoc(c.req.param("id"), body.to, pelaku?.nama ?? body.approver_id);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/sales/docs/:id/cancel", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { approver_id?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  const r = await cancelSalesDoc(c.req.param("id"), pelaku?.nama ?? body.approver_id);
  return c.json(r, r.ok ? 200 : 400);
});

// F11 Approval Engine — kanonik (migrasi 153/190/247). Body:
// { title, description?, nominal?, requestedBy, requestedByUserId?, jenis? }.
// Gerbang izin di BFF; identitas pengaju diisi BFF dari sesi.
app.post("/approval-requests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Parameters<typeof createApprovalRequest>[0] | undefined;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body?.title || !body?.requestedBy) {
    return c.json({ error: "title & requestedBy wajib" }, 400);
  }
  const r = await createApprovalRequest(body);
  return c.json(r, r.ok ? 201 : 400);
});

app.get("/approval-requests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listApprovalRequests({
    status: c.req.query("status") || undefined,
    jenis: c.req.query("jenis") || undefined,
    menungguUserId: c.req.query("menunggu_user_id") || undefined,
  });
  return c.json({ count: rows.length, requests: rows });
});

app.get("/approval-requests/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await getApprovalRequest(c.req.param("id"), { viewerUserId: c.req.query("viewer_user_id") || null });
  if (!r) return c.json({ error: "request tidak ditemukan" }, 404);
  return c.json(r);
});

// Keputusan dari dashboard. user_id WAJIB diisi BFF dari sesi; wewenang
// dicek engine (cekWewenang) — aturan yang sama dengan #APPROVE/#REJECT WA.
app.post("/approval-requests/:id/decide", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { action?: string; note?: string; user_id?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.action !== "approve" && body.action !== "reject") return c.json({ error: "action harus approve|reject" }, 400);
  if (!body.user_id) return c.json({ error: "user_id wajib" }, 400);
  const r = await decideFromDashboard(c.req.param("id"), body.action, body.user_id, body.note ?? null);
  return c.json(r, r.ok ? 200 : 400);
});

// Retry manual kirim notifikasi tahap current — dipakai kalau step pertama
// gagal krn kontak belum dikonfigurasi, lalu config-nya baru diisi belakangan.
app.post("/approval-requests/:id/notify", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await notifyCurrentStep(c.req.param("id"));
  return c.json(r, r.ok ? 200 : 400);
});

// Lengkapi wilayah/kategori request yang dibuat tanpa atribut routing
// (migrasi 190, #1071). Hanya mengisi yang kosong, lalu retry notifikasi.
app.patch("/approval-requests/:id/atribut", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { wilayah?: unknown; kategori?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await lengkapiAtributRequest(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

// ── #OVERTIME — pengajuan lembur (migrasi 190, repo/overtime.ts) ──
// Gerbang akses di layer WEB (BFF + RBAC fitur 'overtime'); identitas pemutus
// dikirim BFF di body `actor` dari sesi login, bukan dipercaya dari klien.
app.get("/overtime", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await listOvertime({
    status: c.req.query("status") || undefined,
    from: c.req.query("from") || undefined,
    to: c.req.query("to") || undefined,
    hod_key: c.req.query("hod_key") || undefined,
    limit: Number(c.req.query("limit")) || undefined,
    offset: Number(c.req.query("offset")) || undefined,
  });
  return c.json({ count: r.rows.length, total_rows: r.total, limit: r.limit, offset: r.offset, rows: r.rows });
});

app.get("/overtime/rules", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rules: await listOvertimeRules(), options: await listOvertimeRuleOptions() });
});

app.post("/overtime/rules", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dept?: string; posisi_pattern?: string; am_id?: string; catatan?: string; created_by?: string } = {};
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const r = await createOvertimeRule(body);
  return c.json(r, r.ok ? 201 : 400);
});

app.patch("/overtime/rules/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { aktif?: boolean } = {};
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || typeof body.aktif !== "boolean") return c.json({ error: "id/aktif tidak valid" }, 400);
  const r = await setOvertimeRuleAktif(id, body.aktif);
  return c.json(r, r.ok ? 200 : 404);
});

app.delete("/overtime/rules/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "id tidak valid" }, 400);
  const r = await deleteOvertimeRule(id);
  return c.json(r, r.ok ? 200 : 404);
});

app.post("/overtime/:id/decide", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { action?: string; note?: string; actor?: { name?: string; hodKey?: string | null; privileged?: boolean; userId?: string | null } } = {};
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "id tidak valid" }, 400);
  if (body.action !== "approve" && body.action !== "reject") return c.json({ error: "action harus approve|reject" }, 400);
  if (!body.actor?.name) return c.json({ error: "actor.name wajib" }, 400);
  const r = await decideOvertime(
    { id },
    body.action,
    { name: body.actor.name, hodKey: body.actor.hodKey ?? null, privileged: body.actor.privileged === true, userId: body.actor.userId ?? null },
    body.note?.trim() || null,
  );
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/overtime/:id/assign-hod", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { hodKey?: string } = {};
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "id tidak valid" }, 400);
  const r = await assignOvertimeHod(id, body.hodKey ?? "");
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/overtime/:id/notify", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "id tidak valid" }, 400);
  const r = await notifyOvertimeApprover(id);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/approval-requests/config/chain", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await listChainConfig(c.req.query("jenis") || undefined) });
});

app.get("/approval-requests/config/alur", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await listAlur(), grup: await listGrupAkses() });
});

app.patch("/approval-requests/config/alur/:jenis", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { slaJam?: unknown; eskalasi?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateAlur(c.req.param("jenis"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.patch("/approval-requests/config/chain/:urutan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    jenis?: string;
    hodKey?: string | null;
    waNumberOverride?: string | null;
    hodKeyMap?: Record<string, string | null>;
    groupKey?: string | null;
    aktif?: boolean;
  } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const urutan = Number(c.req.param("urutan"));
  if (!urutan || !Number.isInteger(urutan)) return c.json({ error: "urutan tidak valid" }, 400);
  const { jenis, ...patch } = body;
  const r = await updateChainConfig(jenis || c.req.query("jenis") || "pengadaan", urutan, patch);
  return c.json(r, r.ok ? 200 : 400);
});

// Serve lampiran PDF/PNG approval (F11). Path-safe (getAttachmentFile join
// di dalam APPROVAL_UPLOAD_ROOT), request_id+attachment_id harus cocok.
app.get("/approval-requests/:id/attachments/:attachmentId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const attachmentId = Number(c.req.param("attachmentId"));
  if (!attachmentId) return c.json({ error: "attachmentId tidak valid" }, 400);
  const file = await getAttachmentFile(c.req.param("id"), attachmentId);
  if (!file) return c.json({ error: "lampiran tidak ditemukan" }, 404);
  return c.body(new Uint8Array(file.buf), 200, {
    "content-type": file.mimeType,
    "content-disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
    "cache-control": "private, max-age=86400",
  });
});

// F19 Forecast Submission Engine — scan gudang (F37 stok + F38 ED) → usulan.
// Manual trigger (tombol "Generate Usulan"), bukan cron di versi ini.
app.post("/forecast/generate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dari?: unknown; sampai?: unknown; jenis?: unknown; brand?: unknown; bufferPersen?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    /* opsional — kosong = 6 bulan terakhir, KSO & Regular, semua brand */
  }
  const r = await generateSuggestions({
    dari: body.dari, sampai: body.sampai, jenis: body.jenis, brand: body.brand, bufferPersen: body.bufferPersen,
  });
  return c.json(r, r.error ? 400 : 200);
});

app.get("/forecast/suggestions", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listSuggestions(c.req.query("status") || undefined);
  return c.json({ count: rows.length, suggestions: rows });
});

app.patch("/forecast/suggestions/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { finalQty?: number | null; notes?: string | null; kategori?: string | null } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateSuggestion(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/forecast/suggestions/:id/dismiss", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { reviewedBy?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* opsional */
  }
  const r = await dismissSuggestion(c.req.param("id"), body.reviewedBy);
  return c.json(r, r.ok ? 200 : 400);
});

// Dokumen cabang × kategori × bulan (migrasi 317) — satu dokumen = satu
// review HoD Sales wilayah (migrasi 326). bolehReview per dokumen dihitung
// untuk pemakai sesi (x-user-id dari BFF).
app.get("/forecast/dokumen", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const aktor = await aktorDariUser(c.req.header("x-user-id"));
  const rows = await listDokumen({
    status: c.req.query("status") || undefined,
    bulan: c.req.query("bulan") || undefined,
    brand: c.req.query("brand") || undefined,
  }, aktor);
  return c.json({ count: rows.length, dokumen: rows });
});

app.get("/forecast/dokumen.xlsx", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await dokumenXlsx({
    status: c.req.query("status") || undefined,
    bulan: c.req.query("bulan") || undefined,
    id: c.req.query("id") || undefined,
    brand: c.req.query("brand") || undefined,
  });
  if ("error" in r) return c.json(r, 400);
  return c.body(new Uint8Array(r.buf), 200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": `attachment; filename="${r.nama.replace(/[^\w.-]/g, "_")}"`,
    "cache-control": "private, no-store",
  });
});

app.post("/forecast/dokumen/:id/submit", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { submittedBy?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.submittedBy) return c.json({ error: "submittedBy wajib" }, 400);
  const r = await submitDokumen(c.req.param("id"), body.submittedBy);
  return c.json(r, r.ok ? 200 : 400);
});

// Review HoD Sales wilayah (migrasi 326): body {keputusan: disetujui|ditolak,
// catatan}. Pemutus dari sesi (x-user-id dari BFF), bukan body; izin
// sebenarnya ditegakkan bolehReview (forecast.ts). Tanpa notifikasi WA.
app.post("/forecast/dokumen/:id/review", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { keputusan?: unknown; catatan?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const aktor = await aktorDariUser(c.req.header("x-user-id"));
  const r = await reviewDokumen(c.req.param("id"), body, aktor);
  return c.json(r, r.ok ? 200 : (r.code ?? 400));
});

app.post("/forecast/dokumen/:id/hitung-ulang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dari?: unknown; sampai?: unknown; jenis?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await hitungUlangDokumen(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/forecast/dokumen/:id/tutup", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { closedBy?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* opsional */
  }
  const r = await tutupDokumen(c.req.param("id"), body.closedBy);
  return c.json(r, r.ok ? 200 : 400);
});

// Rekap Purchasing: barang × cabang dari dokumen yang sudah disetujui HoD Sales.
app.get("/forecast/rekap", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await rekapPurchasing(c.req.query("bulan") ?? "", c.req.query("brand") || undefined);
  return c.json(r, "error" in r ? 400 : 200);
});

app.get("/forecast/rekap.xlsx", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const bulan = c.req.query("bulan") ?? "";
  const r = await rekapXlsx(bulan, c.req.query("brand") || undefined);
  if (!Buffer.isBuffer(r)) return c.json(r, 400);
  return c.body(new Uint8Array(r), 200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": `attachment; filename="Rekap_Forecast_${bulan}.xlsx"`,
    "cache-control": "private, no-store",
  });
});

app.post("/forecast/rekap/link-po", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { bulan?: string; itemId?: number; poNumber?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await linkPoRekap({ bulan: String(body.bulan ?? ""), itemId: Number(body.itemId), poNumber: String(body.poNumber ?? "") });
  return c.json(r, r.ok ? 200 : 400);
});

// Peta cabang penjualan (cabang AM saat faktur) → gudang, untuk rata-rata per gudang (migrasi 319).
app.get("/forecast/cabang-gudang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listCabangGudang());
});

app.post("/forecast/cabang-gudang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { cabang?: string; warehouseKode?: string | null; updatedBy?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await setCabangGudang(String(body.cabang ?? ""), body.warehouseKode ?? null, body.updatedBy ?? null);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/forecast/brand", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ brand: await listBrand() });
});

app.get("/forecast/wilayah-cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await listWilayahCabang() });
});

app.post("/forecast/wilayah-cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { kode?: string; wilayah?: string | null } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.kode) return c.json({ error: "kode wajib" }, 400);
  const r = await setWilayahCabang(body.kode, body.wilayah ?? null);
  return c.json(r, r.ok ? 200 : 400);
});

// F153 — tautkan usulan yang dokumennya sudah disetujui HoD Sales ke PO Accurate yang dibuat
// Purchasing (PO Tracker = cermin Accurate sejak migrasi 205). Lihat komentar
// linkPurchaseOrder (forecast.ts).
app.post("/forecast/suggestions/:id/link-po", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { poNumber?: string } | undefined;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await linkPurchaseOrder(c.req.param("id"), { poNumber: String(body?.poNumber ?? "") });
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/forecast/buffer-config", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await listBufferConfig() });
});

app.post("/forecast/buffer-config", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { itemId?: number; warehouseKode?: string; bufferPersen?: number; updatedBy?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.itemId || !body.warehouseKode || body.bufferPersen == null) {
    return c.json({ error: "itemId, warehouseKode, bufferPersen wajib" }, 400);
  }
  const r = await upsertBufferConfig({
    itemId: body.itemId,
    warehouseKode: body.warehouseKode,
    bufferPersen: Number(body.bufferPersen),
    updatedBy: body.updatedBy ?? null,
  });
  return c.json(r, r.ok ? 200 : 400);
});

// F15 SPH Generator — form intake AM: customer & item dipilih PERSIS dari
// katalog (accurate_customer + product_pricelist), bukan ketik nama. Body:
// { deal_id?, customer_id (WAJIB, id accurate_customer), am_id?, periode?,
//   items: [{pricelist_item_id, qty, diskon_requested}], created_by? }.
// customer_name tidak dikirim/diabaikan — di-derive dari mirror.
app.post("/sph", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Parameters<typeof createSphDraft>[0] | undefined;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  // `customer_id` WAJIB di jalur ini. Endpoint ini cuma dipakai form web
  // /sph/new (lewat BFF /api/sph), dan sejak "link data existing" form itu
  // memaksa memilih dari katalog Accurate. Jalur WA `#SPH` TIDAK lewat sini —
  // ia memanggil createSphDraft langsung dgn nama teks dari pesan, jadi
  // kewajiban di sini tidak mematikannya.
  //
  // customer_name TIDAK lagi diwajibkan: nama di-derive server-side dari
  // mirror di createSphDraft, jadi nama kiriman klien tak dipercaya.
  // Pengecualian: calon customer yang BELUM ada di Accurate (`customer_baru: true`)
  // — nama ketikan dipakai (dirapikan, 3–120 huruf), customer_id dikosongkan.
  // SPH semacam ini tak punya kontak di Accounts, jadi tak bisa dikirim lewat WA.
  const calonBaru = (body as { customer_baru?: unknown } | undefined)?.customer_baru === true;
  if (body && calonBaru) {
    const nama = String(body.customer_name ?? "").trim().replace(/\s+/g, " ");
    if (nama.length < 3 || nama.length > 120) {
      return c.json({ error: "nama calon customer wajib 3–120 huruf" }, 400);
    }
    body = { ...body, customer_id: null, customer_name: nama };
  } else if (!body?.customer_id) {
    return c.json({ error: "customer_id wajib — pilih customer dari katalog Accurate" }, 400);
  }
  // Pembuat = pelaku sesi (x-user-id dari BFF), bukan created_by kiriman klien.
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  const r = await createSphDraft({
    ...body,
    created_by: pelaku?.nama ?? body.created_by ?? null,
    created_by_user_id: pelaku?.userId ?? null,
    created_by_am_id: pelaku?.amId ?? null,
  });
  return c.json(r, r.ok ? 201 : 400);
});

// F15 — daftar SPH utk halaman /sph: total, pembuat, hitungan per status, dan
// aksi yang boleh dilakukan PENONTON (lib/sph-alur.ts) supaya layar tak menebak
// izin. Penonton = x-user-id (sesi, dari BFF); x-bisa-edit = izin edit menu
// Sales Docs yang dihitung BFF dari matriks akses. Keduanya hanya mengubah
// PETUNJUK di layar — gerbang aksi tetap di route aksi masing-masing.
// Query: status (draft|hod_review|approved|sent|canceled|semua|saya), q, limit.
app.get("/sph", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  const r = await listSph(pelaku, c.req.header("x-bisa-edit") === "1", {
    status: c.req.query("status") ?? null,
    q: c.req.query("q") ?? null,
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
  });
  return c.json(r);
});

// F15 dokumen cetak — pengaturan penomoran + syarat default (migrasi 300).
// Didaftarkan SEBELUM /sph/:id supaya "pengaturan" tak dibaca sbg id.
// Ubah: hanya admin/superuser (dicek BFF + ubahPengaturanSph dari x-user-id).
app.get("/sph/pengaturan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const p = await getPengaturanSph();
  if (!p) return c.json({ error: "pengaturan SPH belum ada (migrasi 300 belum dijalankan)" }, 404);
  return c.json(p);
});

app.put("/sph/pengaturan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown> = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  if (!pelaku) return c.json({ error: "identitas pengguna (sesi) wajib" }, 401);
  const r = await ubahPengaturanSph(body, pelaku);
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

app.get("/sph/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const detail = await getSphDetail(c.req.param("id"));
  if (!detail) return c.json({ error: "dokumen tidak ditemukan" }, 404);
  return c.json(detail);
});

// PDF resmi SPH (A4, kop surat). Draft tetap bisa dicetak, bertanda DRAF &
// tanpa nomor. `oleh` (nama pencetak) diisi BFF dari sesi. inline → dibuka di
// tab browser, tetap bisa diunduh dari viewer.
app.get("/sph/:id/pdf", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const detail = await getSphDetail(c.req.param("id"));
  if (!detail) return c.json({ error: "dokumen tidak ditemukan" }, 404);
  const pdf = await sphPdf(detail, { oleh: c.req.query("oleh") ?? null });
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `inline; filename="${namaFileSph(detail)}"`,
  });
});

// Syarat per SPH (draft/hod_review saja). Body: { pembayaran?, pengiriman?,
// masaBerlaku?, harga? }. Izin edit Sales Docs dicek BFF.
app.put("/sph/:id/syarat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  if (!pelaku) return c.json({ error: "identitas pengguna (sesi) wajib" }, 401);
  const r = await ubahSyaratSph(c.req.param("id"), body, pelaku);
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

// F15 — konteks penonton utk halaman detail: aksi yang boleh + alasannya,
// nama pembuat, riwayat (audit_log). Sama dgn GET /sph: hanya penjelas layar.
app.get("/sph/:id/konteks", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  const k = await konteksSph(c.req.param("id"), pelaku, c.req.header("x-bisa-edit") === "1");
  if (!k) return c.json({ error: "dokumen tidak ditemukan" }, 404);
  return c.json(k);
});

// F15 — pilihan tujuan kirim SPH: kontak WA customer di Accounts (sumber sama
// dgn pemeriksaan tujuan di POST /sales/docs/:id/send). Gerbang edit di BFF.
app.get("/sph/:id/kontak", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const k = await kontakWaSph(c.req.param("id"));
  if (!k) return c.json({ error: "dokumen tidak ditemukan" }, 404);
  return c.json({ kontak: k });
});

// Daftar pilihan penanda tangan (approver sesi ditandai 'approver' = default).
app.get("/sph/:id/penanda-tangan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  return c.json({ kandidat: await kandidatPenandaTangan(c.req.param("id"), pelaku) });
});

// Ganti penanda tangan (hod_review/approved). Body: { user_id, jabatan? }.
app.put("/sph/:id/penanda-tangan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { user_id?: string; jabatan?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  if (!pelaku) return c.json({ error: "identitas pengguna (sesi) wajib" }, 401);
  const r = await setPenandaTanganSph(c.req.param("id"), { userId: body.user_id, jabatan: body.jabatan }, pelaku);
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

// Tahap 1/2 approval SPH (HOD Business). draft → hod_review. Tahap 2 pakai
// endpoint sama dgn doc_type lain: POST /sales/docs/:id/approve.
// Peninjau = pelaku sesi (x-user-id); syarat HoD Business aktif / admin /
// superuser + bukan pembuat ditegakkan di hodReviewSph. Body (migrasi 301):
// { setuju_pengecualian?: boolean — wajib true bila ada diskon di atas batas,
//   diskon_tambahan?: {tipe, nilai} | null — hanya boleh MENURUNKAN }.
app.post("/sph/:id/review", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  if (!pelaku) return c.json({ error: "identitas pengguna (sesi) wajib" }, 401);
  let body: Record<string, unknown> = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await hodReviewSph(c.req.param("id"), pelaku, {
    setujuPengecualian: body.setuju_pengecualian === true,
    diskonTambahan: "diskon_tambahan" in body ? body.diskon_tambahan : undefined,
  });
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

// Persetujuan Direktur atas diskon jenjang "direktur" (migrasi 301), di antara
// review HoD dan approve tahap 2. Pelaku = sesi; role direktur / superuser,
// bukan pembuat — ditegakkan di direkturSetujuiSph. Body diabaikan.
app.post("/sph/:id/direktur", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  if (!pelaku) return c.json({ error: "identitas pengguna (sesi) wajib" }, 401);
  const r = await direkturSetujuiSph(c.req.param("id"), pelaku);
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

// HANDOVER §6 — Admin Penawaran konfirmasi 1 baris item nama-varian-kembar.
// Body: { line_item_id }. Wajib dilakukan tiap baris unconfirmed sebelum
// POST /sales/docs/:id/approve bisa lolos utk SPH. Pelaku = sesi (x-user-id),
// pembuat SPH tak boleh mengonfirmasi SPH-nya sendiri.
app.post("/sph/:id/confirm-variant", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { line_item_id?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.line_item_id) return c.json({ error: "line_item_id wajib" }, 400);
  const pelaku = await pelakuDariUser(c.req.header("x-user-id"));
  if (!pelaku) return c.json({ error: "identitas pengguna (sesi) wajib" }, 401);
  const r = await confirmSphVariant(c.req.param("id"), body.line_item_id, pelaku);
  return c.json(r, r.ok ? 200 : r.forbidden ? 403 : 400);
});

// F11 Approval Engine — base/generic (migrasi 106). Body:
// { title, description?, nominal?, requestedBy, requestedByWa? }.
// Retry manual kirim notifikasi tahap current — dipakai kalau step pertama
// gagal krn kontak belum dikonfigurasi, lalu config-nya baru diisi belakangan.
// Serve lampiran PDF/PNG approval (F11). Path-safe (getAttachmentFile join
// di dalam APPROVAL_UPLOAD_ROOT), request_id+attachment_id harus cocok.
// A7 Product Intelligence — agregasi intelijen produk dari pipeline (D1).
app.post("/agents/a7/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runProductIntelligence(), 201);
});

// Read model intelijen produk (live compute, tanpa audit) untuk UI.
app.get("/products/intelligence", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const products = await getProductIntelligence();
  return c.json({ count: products.length, products });
});

// A8 Sentiment & Entity Extraction — anotasi wa_message (D1b). Body opsional:
// { window_hours, group_jid, limit }.
app.post("/agents/a8/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { window_hours?: number; group_jid?: string; limit?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional
  }
  const r = await runSentimentExtraction({
    windowHours: body.window_hours,
    groupJid: body.group_jid,
    limit: body.limit,
  });
  return c.json(r, r.annotated ? 201 : 200);
});

// Read model anotasi (filter sentiment: positive|neutral|negative).
app.get("/messages/annotations", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const annotations = await listAnnotations(c.req.query("sentiment") || undefined);
  return c.json({ count: annotations.length, annotations });
});

// A9 Spider Network Analyst — graf relasi dari anotasi (D1b).
app.post("/agents/a9/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { window_days?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional
  }
  return c.json(await runSpiderNetwork({ windowDays: body.window_days }), 201);
});

// Read model graf jaringan (live compute, tanpa audit) untuk visualisasi UI.
app.get("/network/graph", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const days = Number(c.req.query("window_days")) || 30;
  const graph = computeNetwork(await getNetworkInput(days));
  return c.json(graph);
});

// A10 Executive Synthesis — briefing eksekutif lintas-domain (D6).
app.post("/agents/a10/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { period_label?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional
  }
  return c.json(await runExecutiveSynthesis({ periodLabel: body.period_label }), 201);
});

// Read model briefing eksekutif.
app.get("/briefings", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const briefings = await listBriefings();
  return c.json({ count: briefings.length, briefings });
});

// F170 — Komite KSO, layar per peran (Tahap 4). Izin tab DIPERIKSA DI SINI (Akses Grup,
// repo/kso-komite.ts putuskanIzin) — tidak hanya di BFF — lalu transaksi diberi identitas +
// peran tab sehingga pagar database kso.* ikut berlaku. Identitas = x-user-id dari BFF (sesi).
const ksoKomiteErr = (c: Context, e: unknown) => {
  if (e instanceof GalatKso) return c.json({ error: e.message }, e.status as 400);
  console.error("[kso-komite]", e);
  return c.json({ error: "Gagal memproses permintaan Komite KSO." }, 500);
};
const ksoUser = (c: Context) => (c.req.header("x-user-id") ?? "").trim();
app.get("/kso-komite/tab", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json({ tab: await tabBoleh(u) }); } catch (e) { return ksoKomiteErr(c, e); }
});
// Susunan Komite (migrasi 242) — jabatan & pemegang diisi dari UI; didaftarkan SEBELUM /:tab.
app.get("/kso-komite/susunan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await bacaSusunan(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
app.post("/kso-komite/susunan/:jenis", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const jenis = c.req.param("jenis");
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (jenis !== "pemegang" && jenis !== "jabatan") return c.json({ error: "permintaan tidak sah" }, 400);
  const b = await bodyJson(c);
  try { return c.json(jenis === "pemegang" ? await simpanPemegang(u, b) : await simpanJabatan(u, b)); } catch (e) { return ksoKomiteErr(c, e); }
});
// F172 Bottom Line Alat (migrasi 256 + 263, model GPM Pedoman v01) — lantai harga per tes per model alat; izin fitur
// kso-komite-bottomline diperiksa di repo. Didaftarkan SEBELUM /:tab.
app.get("/kso-komite/bottom-line/akses", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await aksesBottomLine(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
app.get("/kso-komite/bottom-line", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await bacaBottomLine(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
// real bottom (promo / dukungan prinsipal) — endpoint terpisah, hanya fitur kso-komite-bottomline-real
app.get("/kso-komite/bottom-line/real", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await bacaReal(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
// F170 Fase D — Tinjauan Portofolio (migrasi 277). Izin = lihat Bottom Line (kso-komite-bottomline). Sebelum /:tab.
app.get("/kso-komite/portofolio", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await bacaPortofolio(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
// 281: bahan tombol "Hitung ulang biaya" (izin ubah angka Bottom Line; 330: harga = rata-rata beli 12 bln).
app.get("/kso-komite/bottom-line/bahan-otomatis", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await bacaBahanOtomatis(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
// 330: rincian harga beli per barang (rata-rata beli 12 bulan / fallback Price Book) — izin ubah angka Bottom Line.
app.get("/kso-komite/bottom-line/harga-beli", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  try { return c.json(await bacaRincianHargaBeli(u)); } catch (e) { return ksoKomiteErr(c, e); }
});
app.post("/kso-komite/bottom-line/:jenis", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const jenis = c.req.param("jenis");
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  const fn = ({ keputusan: simpanKeputusan, parameter: simpanParameter, angka: simpanAngka, jenis: simpanJenis, dukungan: simpanDukungan, otomatis: simpanBiayaOtomatis } as Record<string, (u: string, b: Record<string, unknown>) => Promise<unknown>>)[jenis];
  if (!fn) return c.json({ error: "permintaan tidak sah" }, 400);
  const b = await bodyJson(c);
  try { return c.json(await fn(u, b)); } catch (e) { return ksoKomiteErr(c, e); }
});
app.get("/kso-komite/:tab", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const tab = c.req.param("tab");
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isTabKso(tab)) return c.json({ error: "tab tidak dikenal" }, 404);
  try { return c.json(await daftarTab(u, tab)); } catch (e) { return ksoKomiteErr(c, e); }
});
app.get("/kso-komite/:tab/rencana/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const tab = c.req.param("tab");
  const id = Number(c.req.param("id"));
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isTabKso(tab) || !Number.isInteger(id) || id <= 0) return c.json({ error: "permintaan tidak sah" }, 400);
  try { return c.json(await detailRencana(u, tab, id)); } catch (e) { return ksoKomiteErr(c, e); }
});
// 17 Nov 2026: riwayat forum (semua forum + status/usulan/putusan tiap usulan), dalam akses tab.
app.get("/kso-komite/:tab/riwayat-forum", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const tab = c.req.param("tab");
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isTabKso(tab)) return c.json({ error: "permintaan tidak sah" }, 400);
  try { return c.json(await riwayatForum(u, tab)); } catch (e) { return ksoKomiteErr(c, e); }
});
// 302: daftar "Belum lengkap" (DRAFT/DITAHAN + kurang) dan "Lolos tanpa forum" (DIPUTUS_AM/DIPUTUS_HOD + mandat), dalam akses tab.
app.get("/kso-komite/:tab/daftar/:filter", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const tab = c.req.param("tab");
  const filter = c.req.param("filter");
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isTabKso(tab) || !isFilterKso(filter)) return c.json({ error: "permintaan tidak sah" }, 400);
  try { return c.json(await daftarFilter(u, tab, filter)); } catch (e) { return ksoKomiteErr(c, e); }
});
// 302: berkas PDF lampiran (Simulator CPRR) — izin tab Komite KSO + RLS boleh_lihat; path tetap wajib di dalam MEDIA_ROOT.
app.get("/kso-komite/:tab/rencana/:id/lampiran/:lid", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const tab = c.req.param("tab");
  const id = Number(c.req.param("id"));
  const lid = Number(c.req.param("lid"));
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isTabKso(tab) || !Number.isInteger(id) || id <= 0 || !Number.isInteger(lid) || lid <= 0) return c.json({ error: "permintaan tidak sah" }, 400);
  let p: string;
  try { p = await berkasLampiran(u, tab, id, lid); } catch (e) { return ksoKomiteErr(c, e); }
  const abs = resolve(p);
  if (!isInsideRoot(abs, MEDIA_ROOT)) return c.json({ error: "berkas di luar root media" }, 403);
  try {
    const buf = await readFile(abs);
    return c.body(buf, 200, { "content-type": "application/pdf", "cache-control": "private, max-age=3600",
                              "content-disposition": `inline; filename="lampiran-kso-${id}-${lid}.pdf"` });
  } catch {
    return c.json({ error: "berkas tak ditemukan" }, 404);
  }
});
// 312: PDF SPH KSO (snapshot kso.sph) — izin tab Komite KSO + RLS boleh_lihat. Dibuat di server (pdfkit).
app.get("/kso-komite/:tab/rencana/:id/sph/:sid", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const tab = c.req.param("tab");
  const id = Number(c.req.param("id"));
  const sid = Number(c.req.param("sid"));
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isTabKso(tab) || !Number.isInteger(id) || id <= 0 || !Number.isInteger(sid) || sid <= 0) return c.json({ error: "permintaan tidak sah" }, 400);
  try {
    const s = await berkasSph(u, tab, id, sid);
    const buf = await sphKsoPdf(s);
    return c.body(new Uint8Array(buf), 200, { "content-type": "application/pdf", "cache-control": "private, no-store",
                                              "content-disposition": `inline; filename="${namaFileSphKso(s)}"` });
  } catch (e) { return ksoKomiteErr(c, e); }
});
app.post("/kso-komite/rencana/:id/:aksi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = ksoUser(c);
  const aksi = c.req.param("aksi");
  const id = Number(c.req.param("id"));
  if (!u) return c.json({ error: "x-user-id wajib" }, 401);
  if (!isAksiKso(aksi) || !Number.isInteger(id) || id <= 0) return c.json({ error: "permintaan tidak sah" }, 400);
  const b = await bodyJson(c);
  try { return c.json(await jalankanAksi(u, id, aksi, b)); } catch (e) { return ksoKomiteErr(c, e); }
});

// F47 — Kontrak KSO & Renewal (fase 1). Gerbang izin (kso-kontrak view/edit)
// ada di BFF apps/web/src/app/api/kso-kontrak/**; `oleh` diisi BFF dari sesi,
// bukan dari input browser. Prefix /kso-kontrak (bukan /kso/…) supaya tak
// tertelan BFF catch-all /api/kso yang memakai izin kso-simulator.
const kontrakErr = (c: Context, e: unknown) => {
  if (e instanceof KontrakError) return c.json({ error: e.message }, e.status);
  throw e;
};
const bodyJson = async (c: Context): Promise<Record<string, unknown>> => {
  try {
    return (await c.req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
};
const olehDari = (b: Record<string, unknown>) => (typeof b.oleh === "string" && b.oleh.trim() ? b.oleh.trim() : null);
// F34 — Aset Tetap (cermin Accurate, migrasi 203). Gerbang izin di BFF.
app.get("/aset-tetap", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const status = ["aktif", "disposed", "habis", "semua"].includes(q.status ?? "") ? (q.status as AsetTetapFilter["status"]) : "aktif";
  return c.json(await listAsetTetap({
    q: q.q, prefix: q.prefix, tipe: q.tipe, status, sort: q.sort, dir: q.dir,
    limit: Number(q.limit) || undefined, offset: Number(q.offset) || undefined,
  }));
});
app.get("/aset-tetap/ringkasan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await ringkasanAsetTetap());
});
app.get("/aset-tetap/:id/jadwal", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "id tak valid" }, 400);
  const r = await jadwalAsetTetap(id);
  return c.json(r, r.ok ? 200 : 404);
});
app.put("/aset-tetap/:id/override", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "id tak valid" }, 400);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const pick: Parameters<typeof simpanOverrideAsetTetap>[1] = {};
  if ("tgl_perolehan_asli" in b) pick.tgl_perolehan_asli = b.tgl_perolehan_asli == null || b.tgl_perolehan_asli === "" ? null : String(b.tgl_perolehan_asli);
  if ("kso_asset_id" in b) pick.kso_asset_id = b.kso_asset_id == null || b.kso_asset_id === "" ? null : Number(b.kso_asset_id);
  if ("catatan" in b) pick.catatan = b.catatan == null ? null : String(b.catatan);
  if (pick.kso_asset_id != null && !(Number.isInteger(pick.kso_asset_id) && pick.kso_asset_id > 0)) return c.json({ error: "kso_asset_id tak valid" }, 400);
  const r = await simpanOverrideAsetTetap(id, pick, olehDari(b));
  return c.json(r, r.ok ? 200 : 400);
});
// F34 fase 2 — jembatan KSO-n ↔ kso_asset. Pratinjau read-only; penerapan hanya
// peringkat "pasti" atau pasangan yang dikonfirmasi (dihitung ulang di server).
app.get("/aset-tetap/rekon-kso", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await pratinjauRekon());
});
app.post("/aset-tetap/rekon-kso/terapkan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  let pilihan: { accurate_id: number; kso_asset_id: number }[] | undefined;
  if (b.pilihan !== undefined) {
    if (!Array.isArray(b.pilihan) || b.pilihan.length === 0 || b.pilihan.length > 500) return c.json({ error: "pilihan harus array 1–500 pasangan" }, 400);
    pilihan = [];
    for (const x of b.pilihan as Record<string, unknown>[]) {
      const a = Number(x?.accurate_id), k = Number(x?.kso_asset_id);
      if (!Number.isInteger(a) || a <= 0 || !Number.isInteger(k) || k <= 0) return c.json({ error: "pasangan tak valid" }, 400);
      pilihan.push({ accurate_id: a, kso_asset_id: k });
    }
  }
  return c.json(await terapkanRekon(olehDari(b), pilihan));
});
app.post("/aset-tetap/rekon-kso/batalkan-otomatis", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  return c.json({ dibatalkan: await batalkanTautanOtomatis(olehDari(b)) });
});
app.get("/aset-tetap/kso-alat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await cariAlatKso(c.req.query("q") ?? "") });
});

app.get("/kso-kontrak", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listKontrak());
});
app.get("/kso-kontrak/kelengkapan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await kelengkapanKontrak());
});
app.get("/kso-kontrak/akun", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ akun: await akunKso() });
});
app.get("/kso-kontrak/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await getKontrak(c.req.param("id"))); } catch (e) { return kontrakErr(c, e); }
});
app.post("/kso-kontrak", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try { return c.json(await buatKontrak(b, olehDari(b)), 201); } catch (e) { return kontrakErr(c, e); }
});
app.patch("/kso-kontrak/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try { return c.json(await ubahKontrak(c.req.param("id"), b, olehDari(b))); } catch (e) { return kontrakErr(c, e); }
});
app.post("/kso-kontrak/:id/status", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try {
    return c.json(await ubahStatusKontrak(c.req.param("id"), String(b.status ?? ""), typeof b.catatan === "string" ? b.catatan : null, olehDari(b)));
  } catch (e) { return kontrakErr(c, e); }
});
app.post("/kso-kontrak/:id/perpanjang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try { return c.json(await perpanjangKontrak(c.req.param("id"), b, olehDari(b)), 201); } catch (e) { return kontrakErr(c, e); }
});
// Dokumen kontrak (MoU/addendum/BAST) — multipart: `file`, `jenis`,
// `keterangan?`, `oleh` (diisi BFF dari sesi). Tipe file dicek dari ISINYA.
app.post("/kso-kontrak/:id/dokumen", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: "invalid multipart body" }, 400);
  }
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "file wajib diisi" }, 400);
  if (file.size > MAKS_DOKUMEN) return c.json({ error: "file maksimal 8 MB" }, 400);
  const teks = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  try {
    const d = await unggahDokumen(c.req.param("id"), { nama: file.name, buf: new Uint8Array(await file.arrayBuffer()) },
      body.jenis, teks(body.keterangan), teks(body.oleh));
    return c.json(d, 201);
  } catch (e) { return kontrakErr(c, e); }
});
app.get("/kso-kontrak/:id/dokumen/:dokId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await bacaDokumen(c.req.param("id"), c.req.param("dokId"));
    // Header wajib ASCII: nama asli (bisa ada huruf non-Latin) lewat filename*.
    const ascii = d.nama.replace(/[^\x20-\x7e]/g, "_");
    return c.body(new Uint8Array(d.buf), 200, {
      "content-type": d.mime,
      "content-disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.nama)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  } catch (e) { return kontrakErr(c, e); }
});
app.delete("/kso-kontrak/:id/dokumen/:dokId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const oleh = c.req.query("oleh")?.trim() || null;
  try { return c.json(await hapusDokumen(c.req.param("id"), c.req.param("dokId"), oleh)); } catch (e) { return kontrakErr(c, e); }
});

// F32 Bukti Pembayaran (migrasi 238) — arsip foto bukti bayar bertanda KODE PENGAJUAN.
// Tanpa OCR/WA/pencocokan Accurate (keputusan Direktur 2026-10-19). Append-only: sengaja
// TIDAK ada PATCH/DELETE. Izin dijaga di BFF (service token mem-bypass JWT di sini);
// `oleh` diisi BFF dari sesi. Multipart: `file`, `kode`, `catatan?`, `oleh`.
const buktiErr = (c: Context, e: unknown) => {
  if (e instanceof BuktiError) return c.json({ error: e.message, ...(e.field ? { field: e.field } : {}) }, e.status);
  throw e;
};
app.post("/bukti-pembayaran", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: "invalid multipart body" }, 400);
  }
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "file wajib diisi", field: "file" }, 400);
  if (file.size > MAKS_BUKTI) return c.json({ error: "file maksimal 8 MB", field: "file" }, 400);
  const teks = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  try {
    const r = await unggahBukti({ nama: file.name, buf: new Uint8Array(await file.arrayBuffer()) }, body.kode, teks(body.catatan), teks(body.oleh));
    return c.json(r, 201);
  } catch (e) { return buktiErr(c, e); }
});
app.get("/bukti-pembayaran", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await daftarBukti({
      kode: c.req.query("kode") ?? undefined, q: c.req.query("q") ?? undefined,
      limit: Number(c.req.query("limit")) || undefined, offset: Number(c.req.query("offset")) || undefined,
    }));
  } catch (e) { return buktiErr(c, e); }
});
app.get("/bukti-pembayaran/:id/file", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await bacaBukti(c.req.param("id"));
    // Header wajib ASCII: nama asli (bisa non-Latin) lewat filename*.
    const ascii = d.nama.replace(/[^ -~]/g, "_");
    return c.body(new Uint8Array(d.buf), 200, {
      "content-type": d.mime,
      "content-disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.nama)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  } catch (e) { return buktiErr(c, e); }
});

// F48 — PMF Scorecard fase 1: win-rate deal per brand x region per kuartal. Read-only (SELECT),
// tanpa LLM/WA/snapshot. ?tahun=YYYY&kuartal=1-4 opsional (default kuartal WIB berjalan).
app.get("/pmf-scorecard", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const p = bacaParamKuartal(c.req.query("tahun"), c.req.query("kuartal"));
  if (typeof p === "string") return c.json({ error: p }, 400);
  return c.json(await getPmfScorecard(p.tahun, p.kuartal));
});

// F21 — pacing sales bulan berjalan per region (faktur netto + SO terbuka vs
// target bulan diprorata hari kerja). ?as_of=YYYY-MM-DD opsional.
app.get("/sales/so-pacing", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getSoPacing(c.req.query("as_of")));
});

// F21 — jalankan alert pacing manual. Sengaja TANPA route BFF (bisa kirim WA ke
// grup HoD). body: {dry_run?, target?}. Default dry_run=true di endpoint ini.
app.post("/sales/so-pacing/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; target?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(await runSoPacingAlert({ dryRun: body.dry_run !== false, target: body.target }));
});

// F59 Direktur Inbox — gabungan antrean approval yang menunggu Direktur (BACA saja;
// memutuskan tetap lewat layar/WA tiap sumber). Gate peran ada di BFF web.
app.get("/direktur-inbox", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listDirekturInbox());
});

// DOC — Document Tracker 7-state (Draft → Sent → Received → Executed → Billed → Paid → Closed; Review/Approved
// dihapus 8 Nov 2026). State dihitung dari mirror Accurate + shipment_tracking + Instalasi + Arsip; hanya checklist
// dokumen dan tautan faktur manual yang ditulis. Izin & identitas pelaku (`by`) ditentukan BFF dari SESI. Param salah
// → 400, SO tak ada → 404, konflik tautan → 409, tabel belum ada (42P01) → 503 migration_pending.
const docTrackerError = (c: Context, e: unknown) => {
  if (e instanceof DocTrackerError) return c.json({ error: e.message }, e.status as 400);
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  throw e;
};
const bodyDocTracker = async (c: Context): Promise<Record<string, unknown>> => {
  try {
    const b = await c.req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    throw new DocTrackerError(400, "body bukan JSON");
  }
};

app.get("/doc-tracker", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(
      await listDocTracker({
        hari: parseHariDoc(c.req.query("hari")),
        state: parseState(c.req.query("state")),
        q: c.req.query("q"),
        billingRisiko: c.req.query("billing") === "1",
        dikirimBelumDibayar: c.req.query("dikirim_belum_dibayar") === "1",
        anomali: c.req.query("anomali") === "1",
        sort: ((v) => (isDocSort(v) ? v : undefined))(c.req.query("sort")),
        dir: c.req.query("dir") === "asc" ? "asc" : "desc",
        limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
        offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
      }),
    );
  } catch (e) {
    return docTrackerError(c, e);
  }
});

app.get("/doc-tracker/:soId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await getDocTracker(parseSoId(c.req.param("soId"))));
  } catch (e) {
    return docTrackerError(c, e);
  }
});

app.post("/doc-tracker/:soId/dokumen", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyDocTracker(c);
    if (typeof b.ada !== "boolean") throw new DocTrackerError(400, "ada harus true/false");
    await setDokumen(parseSoId(c.req.param("soId")), String(b.jenis ?? ""), b.ada, String(b.by ?? ""), b.catatan == null ? null : String(b.catatan));
    return c.json({ ok: true });
  } catch (e) {
    return docTrackerError(c, e);
  }
});

app.post("/doc-tracker/:soId/faktur", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyDocTracker(c);
    await tautkanFaktur(parseSoId(c.req.param("soId")), parseSoId(String(b.invoice_id ?? "")), String(b.by ?? ""));
    return c.json({ ok: true });
  } catch (e) {
    return docTrackerError(c, e);
  }
});

app.post("/doc-tracker/:soId/faktur/lepas", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyDocTracker(c);
    await lepasFaktur(parseSoId(c.req.param("soId")), parseSoId(String(b.invoice_id ?? "")));
    return c.json({ ok: true });
  } catch (e) {
    return docTrackerError(c, e);
  }
});

// F59 — susun/kirim digest WA manual. Sengaja TANPA route BFF (bisa mengirim WA ke
// Direktur): hanya operator via service token. body: {dry_run?, target?}.
// DEFAULT dry_run=true — kirim sungguhan harus eksplisit `dry_run:false`.
app.post("/direktur-inbox/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; target?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(await runDirekturInbox({ dryRun: body.dry_run !== false, target: body.target }));
});

// F96 Cohort & Lead Source Analytics — hanya baca, agregat (tanpa data per customer/lead).
// Izin dicek di BFF (menu /kohort). `tahun` opsional (default tahun berjalan WIB).
const tahunQuery = (v: string | undefined): number | undefined => (v && /^\d{4}$/.test(v) ? Number(v) : undefined);
app.get("/kohort/retensi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getRetensi({ tahun: tahunQuery(c.req.query("tahun")) }));
});
app.get("/kohort/lead-source", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getLeadSource({ tahun: tahunQuery(c.req.query("tahun")) }));
});

// F85 Senin Morning Brief — read model (tab "Senin Brief" di /briefings).
app.get("/senin-brief", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const briefs = await listSeninBriefs();
  return c.json({ count: briefs.length, briefs });
});

// F110 Pre-Meeting Briefing Direktur — PDF dari brief F85 yang SUDAH tersimpan
// (tak menghitung ulang, tak mengirim WA). `latest` = brief terbaru; selain itu
// /senin-brief/:tahun/:minggu/pdf. `oleh` (nama pencetak) diisi BFF dari sesi.
const kirimSeninPdf = async (c: Context, tahun?: number, minggu?: number) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const brief = await getSeninBrief(tahun, minggu);
  if (!brief) return c.json({ error: "Senin Brief belum ada untuk minggu itu" }, 404);
  const pdf = await seninBriefPdf(brief, { oleh: c.req.query("oleh") ?? null });
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${namaFilePdf(brief)}"`,
  });
};
app.get("/senin-brief/latest/pdf", (c) => kirimSeninPdf(c));
app.get("/senin-brief/:tahun/:minggu/pdf", (c) => {
  const tahun = Number(c.req.param("tahun"));
  const minggu = Number(c.req.param("minggu"));
  if (!Number.isInteger(tahun) || !Number.isInteger(minggu) || minggu < 1 || minggu > 53) {
    return c.json({ error: "tahun/minggu tak valid" }, 400);
  }
  return kirimSeninPdf(c, tahun, minggu);
});

// F92 Report Library — 6 laporan eksekutif (KPI HoD, pipeline, AR aging, stok, produk,
// churn). Data memanggil fungsi repo yang sama dengan halaman sumber, dengan scope
// dari x-user-id (BFF mengirimnya) — jadi AM tak melihat data AM lain lewat menu ini.
// Gerbang izin per laporan = menu sumbernya, dijaga di BFF web.
const laporanDari = async (c: Context) => {
  if (!isDbEnabled()) return { err: c.json({ error: "DATABASE_URL off" }, 503) } as const;
  const key = c.req.param("key") ?? "";
  if (!adalahKeyLaporan(key)) return { err: c.json({ error: "laporan tak dikenal" }, 404) } as const;
  return { laporan: await susunLaporan(key, await scopeOf(c)) } as const;
};
app.get("/report-library/:key", async (c) => {
  const r = await laporanDari(c);
  return "err" in r ? r.err : c.json(pratinjauLaporan(r.laporan, Number(c.req.query("hal") ?? 0), Number(c.req.query("per") ?? 10)));
});
// Semua laporan yang diminta dalam SATU PDF. `keys` = daftar key dipisah koma, sudah
// disaring BFF menurut izin menu sumber user; di sini hanya key valid yang dipakai.
// Didaftarkan SEBELUM /:key/pdf supaya "semua" tak dibaca sebagai key.
app.get("/report-library/semua/pdf", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const keys = [...new Set((c.req.query("keys") ?? "").split(",").map((k) => k.trim()).filter(adalahKeyLaporan))];
  if (keys.length === 0) return c.json({ error: "keys wajib (daftar key laporan, dipisah koma)" }, 400);
  const scope = await scopeOf(c);
  const semua = await Promise.all(keys.map((k) => susunLaporan(k, scope)));
  const bagian = semua.filter((l) => l.baris.length > 0).map((l) => ({ judul: l.judul, ringkasan: l.ringkasan, header: l.header, baris: l.baris }));
  if (bagian.length === 0) return c.json({ error: "semua laporan kosong — tak ada baris untuk dicetak" }, 404);
  const pdf = await tabelPdfGabungan(bagian, "Report Library", { oleh: c.req.query("oleh") ?? null });
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${namaFileTabelPdf("Report Library")}"`,
  });
});
app.get("/report-library/:key/pdf", async (c) => {
  const r = await laporanDari(c);
  if ("err" in r) return r.err;
  const { laporan } = r;
  if (laporan.baris.length === 0) return c.json({ error: "laporan kosong — tak ada baris untuk dicetak" }, 404);
  const pdf = await tabelPdf(
    { judul: laporan.judul, ringkasan: laporan.ringkasan, header: laporan.header, baris: laporan.baris },
    { oleh: c.req.query("oleh") ?? null },
  );
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${namaFileTabelPdf(laporan.judul)}"`,
  });
});

// F85 — susun brief manual (uji / generate ulang). Sengaja TANPA route BFF:
// endpoint ini bisa mengirim WA ke Direktur, jadi hanya dipanggil operator
// lewat service token. body: {dry_run?, kirim_wa?, iso_year?, iso_week?}.
// Default kirim_wa=false di sini (beda dari job Senin) supaya generate ulang
// tak mengirim WA dobel tanpa sengaja.
app.post("/senin-brief/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; kirim_wa?: boolean; iso_year?: number; iso_week?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await runSeninBrief({
    dryRun: body.dry_run, kirimWa: body.kirim_wa === true,
    isoYear: body.iso_year, isoWeek: body.iso_week,
  });
  return c.json(r);
});

// F63 Weekly Briefing Direktur — read model (tab "Briefing Mingguan" di /briefings).
app.get("/weekly-briefing", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const briefs = await listBriefingMingguan();
  return c.json({ count: briefs.length, briefs });
});

// F63 — susun briefing manual (uji / generate ulang). Sengaja TANPA route BFF: bisa
// mengirim WA, jadi hanya dipanggil operator lewat service token. body: {dry_run?,
// kirim_wa?, iso_year?, iso_week?}. Default dry_run=true (beda dari job Senin) dan
// kirim_wa=false — generate ulang tak boleh menimpa data atau mengirim WA tanpa sengaja.
// F63 — PDF Briefing Mingguan: narasi tersimpan + papan WatchPoint minggu DASAR
// (minggu yang rekapnya dibaca) + riwayat 8 minggu. Tak mengirim WA, tak memanggil AI.
// `oleh` (nama pencetak) diisi BFF dari sesi.
app.get("/weekly-briefing/:tahun/:minggu/pdf", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const tahun = Number(c.req.param("tahun"));
  const minggu = Number(c.req.param("minggu"));
  if (!Number.isInteger(tahun) || !Number.isInteger(minggu) || minggu < 1 || minggu > 53) {
    return c.json({ error: "tahun/minggu tak valid" }, 400);
  }
  const b = await getBriefingMingguan(tahun, minggu);
  if (!b) return c.json({ error: "Briefing Mingguan belum ada untuk minggu itu" }, 404);
  const dasar = isoWeekOf(new Date(`${b.dasar_dari.slice(0, 10)}T00:00:00Z`));
  const board = await papanDasar(dasar.isoYear, dasar.isoWeek);
  const riwayat = await riwayatMetrik(dasar.isoYear, dasar.isoWeek, 8).catch(() => new Map<string, (number | null)[]>());
  const pdf = await briefingMingguanPdf({
    iso_year: b.iso_year, iso_week: b.iso_week, periode: b.periode,
    dasar_label: board?.periode ?? `${b.dasar_dari} s/d ${b.dasar_sampai}`,
    n_rekap: b.n_rekap, n_resume: b.n_resume, content: b.content, narasi_ok: b.narasi_ok,
    generated_at: b.generated_at, board, riwayat,
  }, { oleh: c.req.query("oleh") ?? null });
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${namaFileBriefingPdf(b.iso_year, b.iso_week)}"`,
  });
});

app.post("/weekly-briefing/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; kirim_wa?: boolean; iso_year?: number; iso_week?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(
    await runWeeklyBriefing({
      dryRun: body.dry_run !== false, kirimWa: body.kirim_wa === true,
      isoYear: body.iso_year, isoWeek: body.iso_week,
    }),
  );
});

// A11 Coaching Outcome Synthesis — coaching per AM (D1). Body opsional: { period }.
app.post("/agents/a11/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { period?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional
  }
  const r = await runCoachingSynthesis({ period: body.period });
  return c.json(r, r.synthesized ? 201 : 200);
});

// Read model catatan coaching (filter am_id).
app.get("/coaching/notes", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const notes = await listCoachingNotes(c.req.query("am_id") || undefined);
  return c.json({ count: notes.length, notes });
});

// A12 People Analytics — rollup SDM tingkat-organisasi dari coaching_note (D6).
app.post("/agents/a12/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runPeopleAnalytics(), 201);
});

// Read model people analytics (live compute, tanpa audit) untuk UI.
app.get("/people/analytics", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(computePeopleAnalytics(await getLatestCoachingNotes()));
});

// ── Visit report AM (geotag + foto-URL; port legacy visit_geo/report_photo) ──
app.post("/visits", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    am_id?: string;
    deal_id?: string;
    customer_name?: string;
    photo_url?: string;
    lat?: number;
    lon?: number;
    visit_timestamp?: string;
    visit_date?: string;
    note?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id) return c.json({ error: "am_id wajib" }, 400);
  // Gerbang TULIS. Sebelumnya endpoint ini tak punya gerbang sama sekali:
  // siapa pun yang bisa login — termasuk `viewer` — dapat mem-POST kunjungan
  // atas nama AM mana pun. Menyembunyikan tombolnya di web (canAddVisit) hanya
  // menghilangkannya dari pandangan, bukan menutup endpointnya.
  //
  // Polanya disamakan dengan POST /reminders yang sudah benar. `viewer`
  // ditolak eksplisit karena ia lolos dua saringan lain: bukan admin, bukan AM,
  // jadi resolveScope memberinya scope penuh lewat cabang terakhir.
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (/^viewer$/i.test(String(scope.role ?? ""))) {
    return c.json({ error: "forbidden — viewer tidak boleh mencatat kunjungan" }, 403);
  }
  if (scope.amOnly && scope.amId && body.am_id !== scope.amId) {
    return c.json({ error: "forbidden — hanya boleh mencatat kunjungan atas nama sendiri" }, 403);
  }
  // lat/lon wajib. Tanpa koordinat, sales_plan.visit_lat NULL dan kunjungannya
  // tak akan pernah muncul di GET /visits (filter `visit_lat IS NOT NULL`) —
  // tersimpan tapi hilang. Ditolak di sini, bukan disimpan diam-diam. Di luar
  // bbox Indonesia tetap diterima (geo_status='out_of_bounds'); yang ditolak
  // hanya koordinat yang tidak ada atau bukan angka.
  if (!Number.isFinite(body.lat) || !Number.isFinite(body.lon)) {
    return c.json(
      { error: "lat & lon wajib berupa angka — kunjungan tanpa koordinat tidak akan tampil di GET /visits" },
      400,
    );
  }
  try {
    const r = await createVisit({
      am_id: body.am_id,
      deal_id: body.deal_id,
      customer_name: body.customer_name,
      photo_url: body.photo_url,
      lat: body.lat as number,
      lon: body.lon as number,
      visit_timestamp: body.visit_timestamp,
      visit_date: body.visit_date,
      note: body.note,
    });
    return c.json(r, 201);
  } catch (e) {
    // am_id di luar roster = kesalahan pemanggil, bukan kegagalan server: 400
    // dengan pesan yang bisa ditampilkan form. Error lain tetap naik jadi 500.
    if (e instanceof AmTidakDikenalError) return c.json({ error: e.message }, 400);
    throw e;
  }
});

// Read model visit (filter geo_status: ok|out_of_bounds|no_geo|date_mismatch).
// Ber-scope row-level: AM = kunjungannya sendiri, HoD = cabang timnya.
//
// Paginasi + filter + urut dikerjakan di SQL (?limit&offset&status&q&from&to&
// sort&dir). Dulu endpoint ini selalu mengirim 1000 baris terbaru dan filter
// status dijalankan di memori setelahnya, sehingga tabel /visits kehilangan
// baris yang lebih lama tanpa memberi tanda apa pun — kartu "Total kunjungan"
// bilang 1961 sementara tabelnya berhenti di 1000. `total_rows` sengaja
// dipisah dari `count` supaya UI bisa membedakan "yang dikirim" dari "yang
// cocok filter"; bentuk response mengikuti /stock/branch & /stock/batch.
app.get("/visits", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await resolveScope(c.req.header("x-user-id"));
  const q = c.req.query();
  const { rows, total, limit, offset } = await listVisits(
    {
      status: q.status || undefined,
      q: q.q || undefined,
      from: q.from || undefined,
      to: q.to || undefined,
      // Nama kolom urut divalidasi di sini — tak pernah masuk SQL mentah.
      sort: isVisitSort(q.sort) ? q.sort : undefined,
      dir: q.dir === "asc" ? "asc" : "desc",
      limit: q.limit ? Number(q.limit) : undefined,
      offset: q.offset ? Number(q.offset) : undefined,
    },
    scope,
  );
  return c.json({ count: rows.length, total_rows: total, limit, offset, visits: rows });
});

// Brief kepatuhan geotag (per-status + flagged).
app.get("/visits/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await visitSummary(await resolveScope(c.req.header("x-user-id"))));
});

// KPI F16 CRM Fase 1: timeliness input ≤48 jam + capaian target kunjungan
// mingguan per AM. ?week=-1 → minggu lalu (dipakai rekap Senin).
app.get("/visits/kpi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const raw = Number(c.req.query("week"));
  // Clamp: hanya minggu ini & ke belakang, biar tak diminta hitung minggu absurd.
  const week = Number.isFinite(raw) ? Math.min(0, Math.max(-52, Math.trunc(raw))) : 0;
  return c.json(await visitKpi(await resolveScope(c.req.header("x-user-id")), week));
});

// Detail 1 visit (didaftarkan SETELAH /visits/summary & /visits/kpi biar literal menang).
// Di luar scope → 404 (sama seperti tak ada), jangan bocorkan keberadaannya.
app.get("/visits/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const v = await getVisit(c.req.param("id"), await resolveScope(c.req.header("x-user-id")));
  return v ? c.json(v) : c.json({ error: "visit tak ditemukan" }, 404);
});

// Serve file media (foto kunjungan dari capture openclaw, ATAU upload aset
// GA F132) — HANYA di bawah root yang diizinkan BFF lewat header `x-media-scope`
// ("wa" = MEDIA_ROOT, "ga" = GA_UPLOAD_ROOT; lihat media-akses.ts), path-validated
// anti traversal. BFF menentukan scope dari izin menu (Visits / Aset GA / Relokasi);
// tanpa header = tak ada root (403).
const MEDIA_ROOT = mediaRootWa();
const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", pdf: "application/pdf",
};
app.get("/media", async (c) => {
  const p = c.req.query("p");
  if (!p) return c.json({ error: "param p wajib" }, 400);
  const abs = resolve(p);
  const roots = rootDariScope(c.req.header("x-media-scope"), { wa: MEDIA_ROOT, ga: GA_UPLOAD_ROOT });
  if (!roots.some((root) => isInsideRoot(abs, root))) {
    return c.json({ error: "path di luar root media yang diizinkan" }, 403);
  }
  try {
    const buf = await readFile(abs);
    const ext = abs.split(".").pop()?.toLowerCase() ?? "";
    return c.body(buf, 200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": "private, max-age=86400",
    });
  } catch {
    return c.json({ error: "file tak ditemukan" }, 404);
  }
});

// Upload foto/dokumen aset GA (F132) — multipart/form-data, field `kind`
// (foto|dokumen) + `file`. Disimpan di GA_UPLOAD_ROOT (BUKAN MEDIA_ROOT —
// itu utk media WA inbound, beda sumber & siklus hidup), nama file
// di-generate (uuid asset + timestamp) supaya tak collide/predictable.
const GA_UPLOAD_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};
app.post("/ga-assets/:id/upload", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = c.req.param("id");
  let body: Record<string, unknown>;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: "invalid multipart body" }, 400);
  }
  const kind = body.kind;
  if (kind !== "foto" && kind !== "dokumen") return c.json({ error: "kind harus foto|dokumen" }, 400);
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "file wajib diisi" }, 400);
  const ext = GA_UPLOAD_MIME_EXT[file.type];
  if (!ext) return c.json({ error: `tipe file "${file.type}" tak didukung (jpg/png/webp/pdf)` }, 400);
  if (file.size > 10 * 1024 * 1024) return c.json({ error: "file maksimal 10MB" }, 400);
  // Cek aset ADA dulu sebelum tulis file ke disk — kebalikannya bikin file
  // yatim nyangkut permanen tiap kali id-nya salah (setAssetFile menolak
  // rapi, tapi writeFile sudah kadung jalan).
  if (!(await getGaAsset(id))) return c.json({ error: "aset tidak ditemukan" }, 400);

  await mkdir(GA_UPLOAD_ROOT, { recursive: true });
  const filename = `${id}-${kind}-${Date.now()}.${ext}`;
  const abs = resolve(GA_UPLOAD_ROOT, filename);
  await writeFile(abs, Buffer.from(await file.arrayBuffer()));

  const r = await setAssetFile(id, kind, abs);
  return c.json(r, r.ok ? 200 : 400);
});

// ── Daily TODO/plan per AM (port legacy sales_todo) ──
app.post("/todos", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_id?: string; am_name?: string; tanggal?: string; items?: string[]; raw_body?: string; is_late_plan?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id || !body.tanggal || !Array.isArray(body.items)) {
    return c.json({ error: "am_id, tanggal (YYYY-MM-DD), items[] wajib" }, 400);
  }
  const r = await upsertDailyTodo({
    am_id: body.am_id,
    am_name: body.am_name,
    tanggal: body.tanggal,
    items: body.items,
    raw_body: body.raw_body,
    is_late_plan: body.is_late_plan,
  });
  return c.json(r, 201);
});

// Daftar per halaman untuk menu Plan Operasional (lihat listTodosPaged).
app.get("/todos/list", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const r = await listTodosPaged({
    q: q.q || undefined,
    from: q.from || undefined,
    to: q.to || undefined,
    sort: isTodoSort(q.sort) ? q.sort : undefined,
    dir: q.dir === "asc" ? "asc" : "desc",
    limit: q.limit ? Number(q.limit) : undefined,
    offset: q.offset ? Number(q.offset) : undefined,
  });
  return c.json({ count: r.rows.length, total_rows: r.total, limit: r.limit, offset: r.offset, todos: r.rows });
});

app.get("/todos", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const todos = await listTodos(c.req.query("am_id") || undefined, c.req.query("date") || undefined);
  return c.json({ count: todos.length, todos });
});

// Tandai plan harian sudah di-#REPORT (am_id + tanggal).
app.post("/todos/report", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_id?: string; tanggal?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id || !body.tanggal) return c.json({ error: "am_id + tanggal wajib" }, 400);
  const r = await markTodoReported(body.am_id, body.tanggal);
  return c.json(r, r.ok ? 200 : 404);
});

// ── Master data CRM: user/AM roster + territory (port legacy master_*) ──
app.post("/master/users", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    am_id?: string; nama?: string; panggilan?: string; wa_number?: string;
    role?: string; posisi?: string; cabang?: string; area?: string;
    aktif?: boolean; wajib_plan_report?: boolean;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id || !body.nama) return c.json({ error: "am_id + nama wajib" }, 400);
  return c.json(await upsertUser({ am_id: body.am_id, nama: body.nama, panggilan: body.panggilan, wa_number: body.wa_number, role: body.role, posisi: body.posisi, cabang: body.cabang, area: body.area, aktif: body.aktif, wajib_plan_report: body.wajib_plan_report }), 201);
});

app.get("/master/users", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const aktifQ = c.req.query("aktif");
  const users = await listUsers({
    role: c.req.query("role") || undefined,
    aktif: aktifQ === undefined ? undefined : aktifQ === "true",
  });
  return c.json({ count: users.length, users });
});

app.post("/master/territories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_panggilan?: string; hod_panggilan?: string; cabang?: string; kota?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_panggilan || !body.hod_panggilan || !body.cabang || !body.kota) {
    return c.json({ error: "am_panggilan, hod_panggilan, cabang, kota wajib" }, 400);
  }
  return c.json(await upsertTerritory({ am_panggilan: body.am_panggilan, hod_panggilan: body.hod_panggilan, cabang: body.cabang, kota: body.kota }), 201);
});

app.get("/master/territories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const territories = await listTerritories();
  return c.json({ count: territories.length, territories });
});

// ── Leave/cuti + holiday (port legacy user_leave + master_holiday) ──
app.post("/holidays", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { tanggal?: string; keterangan?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.tanggal || !body.keterangan) return c.json({ error: "tanggal + keterangan wajib" }, 400);
  return c.json(await upsertHoliday(body.tanggal, body.keterangan), 201);
});

app.get("/holidays", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const holidays = await listHolidays();
  return c.json({ count: holidays.length, holidays });
});

app.delete("/holidays/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteHoliday(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.post("/leave", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_id?: string; start_date?: string; end_date?: string; jenis?: string; keterangan?: string; backup_am_id?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id || !body.start_date || !body.end_date || !body.jenis) {
    return c.json({ error: "am_id, start_date, end_date, jenis(sakit|cuti|ijin) wajib" }, 400);
  }
  if (!["sakit", "cuti", "ijin"].includes(body.jenis)) {
    return c.json({ error: "jenis harus sakit|cuti|ijin" }, 400);
  }
  // F55 — pengganti (backup PIC): wajib utk cuti, harus aktif & tidak ikut cuti.
  const backupAmId = body.backup_am_id?.trim() || null;
  const backupErr = await checkBackup({
    am_id: body.am_id, jenis: body.jenis, start_date: body.start_date, end_date: body.end_date, backup_am_id: backupAmId,
  });
  if (backupErr) return c.json({ error: backupErr }, 400);
  const created = await createLeave({
    am_id: body.am_id,
    start_date: body.start_date,
    end_date: body.end_date,
    jenis: body.jenis as "sakit" | "cuti" | "ijin",
    keterangan: body.keterangan,
    backup_am_id: backupAmId,
  });
  if (backupAmId) notifyLeaveBackupInBackground(created.id);
  return c.json(created, 201);
});

app.get("/leave", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const leave = await listLeave(c.req.query("am_id") || undefined);
  return c.json({ count: leave.length, leave });
});

// Pending leave (detect-leave HRD) yg belum diputus — buat dashboard.
app.get("/leave/pending", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const pending = await listPendingLeave();
  return c.json({ count: pending.length, pending });
});

// Approve/reject pending dari dashboard. body: {approve: boolean, decided_by?, backup_am_id?}.
// F55: approve cuti wajib menyertakan backup_am_id (pengganti).
app.post("/leave/pending/:id/decide", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { approve?: boolean; decided_by?: string; backup_am_id?: string | null } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await decidePendingLeave(
    Number(c.req.param("id")), body.approve === true, body.decided_by, body.backup_am_id?.trim() || null,
  );
  if (r.leave_id) notifyLeaveBackupInBackground(r.leave_id);
  return c.json(r, r.ok ? 200 : r.error === "not-found-or-decided" ? 404 : 400);
});

app.patch("/leave/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { start_date?: string; end_date?: string; jenis?: string; keterangan?: string; backup_am_id?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.jenis && !["sakit", "cuti", "ijin"].includes(body.jenis)) {
    return c.json({ error: "jenis harus sakit|cuti|ijin" }, 400);
  }
  // F55 — validasi pengganti terhadap keadaan SETELAH edit (field yang tak
  // dikirim = nilai lama). backup_am_id tidak dikirim = tidak diubah.
  const cur = await getLeave(c.req.param("id"));
  if (!cur) return c.json({ updated: 0 }, 404);
  const backupAmId = body.backup_am_id === undefined ? undefined : body.backup_am_id?.trim() || null;
  const backupErr = await checkBackup({
    am_id: cur.am_id,
    jenis: body.jenis ?? cur.jenis,
    start_date: body.start_date ?? cur.start_date,
    end_date: body.end_date ?? cur.end_date,
    backup_am_id: backupAmId === undefined ? cur.backup_am_id : backupAmId,
  });
  if (backupErr) return c.json({ error: backupErr }, 400);
  const r = await updateLeave(c.req.param("id"), {
    start_date: body.start_date,
    end_date: body.end_date,
    jenis: body.jenis as "sakit" | "cuti" | "ijin" | undefined,
    keterangan: body.keterangan,
    backup_am_id: backupAmId,
  });
  // Pengganti/rentang berubah → umumkan ulang (notifyLeaveBackup menahan yang tak berubah).
  if (r.updated) notifyLeaveBackupInBackground(cur.id);
  return c.json(r, r.updated ? 200 : 404);
});

app.delete("/leave/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteLeave(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

// Cek apakah AM sedang cuti/libur pada tanggal tertentu (untuk exempt reminder).
app.get("/leave/check", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const amId = c.req.query("am_id");
  const date = c.req.query("date");
  if (!amId || !date) return c.json({ error: "am_id + date wajib" }, 400);
  return c.json(await isOnLeave(amId, date));
});

// Auto-deteksi cuti dari teks bebas (keyword + tanggal).
app.post("/leave/detect", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_id?: string; text?: string; date?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id || !body.text) return c.json({ error: "am_id + text wajib" }, 400);
  const r = await detectLeave(body.am_id, body.text, body.date);
  return c.json(r, r.detected ? 201 : 200);
});

// ── Instalasi Alat Lifecycle (F22, AFTERSALES) — checklist 5 langkah sekuensial:
// PO control → SJ → Teknisi assign → Training done → BAST. ──
app.post("/installations", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // Alat & customer kini dipilih dari katalog: yang diterima product_id +
  // account_id, BUKAN nama. Nama di-snapshot server-side dari mirror (lihat
  // createInstallation) supaya klien tak bisa mengarang nama utk id yang benar.
  let body: {
    product_id?: number;
    account_id?: number | null;
    customer_baru?: string;
    serial_number?: string;
    cabang?: string;
    po_number?: string;
    created_by?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.product_id == null || (body.account_id == null && !body.customer_baru?.trim())) {
    return c.json({ error: "product_id + (account_id ATAU customer_baru) wajib — alat dari katalog, customer dari katalog atau customer baru" }, 400);
  }
  // SN boleh kosong saat unit dibuat (alat belum keluar gudang); diisi lewat
  // POST /installations/:id/serial-number dan wajib sebelum BAST (markBast).
  const r = await createInstallation({
    product_id: Number(body.product_id),
    account_id: body.account_id == null ? null : Number(body.account_id),
    customer_baru: body.customer_baru ?? null,
    serial_number: body.serial_number,
    cabang: body.cabang,
    po_number: body.po_number,
    created_by: body.created_by,
  });
  if (!r.ok) return c.json({ error: r.error }, 400);
  return c.json(r.row, 201);
});

// Opsi form Instalasi (daftar cabang + cabang wilayah customer). Didaftarkan
// SEBELUM /installations/:id supaya "options" tak dibaca sebagai id.
app.get("/installations/options", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const raw = c.req.query("account_id");
  const acc = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  return c.json(await installationOptions(acc));
});

// Saran SN dari Populasi Alat untuk item terpilih (migrasi 287). Sebelum /:id.
app.get("/installations/sn-options", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const raw = c.req.query("product_id");
  if (!raw || !/^\d+$/.test(raw)) return c.json({ error: "product_id wajib angka" }, 400);
  return c.json(await saranSnInstalasi(Number(raw)));
});

app.get("/installations", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const units = await listInstallations(c.req.query("status") || undefined, c.req.query("q") || undefined);
  return c.json({ count: units.length, units });
});

app.get("/installations/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const u = await getInstallationById(c.req.param("id"));
  return u ? c.json(u) : c.json({ error: "unit instalasi tidak ditemukan" }, 404);
});

app.post("/installations/:id/po-control", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { po_number?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // po_number opsional di langkah ini
  }
  const r = await markPoControl(c.req.param("id"), body.po_number);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/installations/:id/sj", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { sj_number?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.sj_number) return c.json({ error: "sj_number wajib" }, 400);
  const r = await markSj(c.req.param("id"), body.sj_number);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/installations/:id/assign-teknisi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // Teknisi dipilih dari roster: yang diterima teknisi_id (uuid
  // teknisi_capacity), bukan nama. Nama di-snapshot di markTeknisiAssign.
  let body: { teknisi_id?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.teknisi_id) return c.json({ error: "teknisi_id wajib — teknisi dipilih dari roster" }, 400);
  const r = await markTeknisiAssign(c.req.param("id"), body.teknisi_id);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/installations/:id/training", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { training_notes?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // training_notes opsional
  }
  const r = await markTrainingDone(c.req.param("id"), body.training_notes);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/installations/:id/serial-number", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { serial_number?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await setSerialNumber(c.req.param("id"), String(body.serial_number ?? ""));
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/installations/:id/bast", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { bast_number?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.bast_number) return c.json({ error: "bast_number wajib" }, 400);
  const r = await markBast(c.req.param("id"), body.bast_number);
  return c.json(r, r.ok ? 200 : 400);
});

// ── Competitor intelligence (port legacy competitor_intel) ──
app.post("/competitor", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    am_id?: string; customer_name?: string; tanggal?: string; vendor?: string;
    produk?: string; produk_kategori?: string; harga_text?: string; harga_numeric?: number; konteks?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.tanggal || !body.vendor) return c.json({ error: "tanggal + vendor wajib" }, 400);
  return c.json(
    await recordCompetitor({
      am_id: body.am_id, customer_name: body.customer_name, tanggal: body.tanggal,
      vendor: body.vendor, produk: body.produk, produk_kategori: body.produk_kategori,
      harga_text: body.harga_text, harga_numeric: body.harga_numeric, konteks: body.konteks,
    }),
    201,
  );
});

// F131: brand Wahana sendiri disembunyikan secara bawaan; ?sendiri=1 = semua.
app.get("/competitor", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const items = await listCompetitor(c.req.query("vendor") || undefined, 1000, { termasukSendiri: c.req.query("sendiri") === "1" });
  return c.json({ count: items.length, items });
});

app.get("/competitor/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const summary = await competitorSummary({ termasukSendiri: c.req.query("sendiri") === "1" });
  return c.json({ count: summary.length, summary });
});

// F131 — kompetitor dominan per cabang × kategori (deteksi) + konfirmasi HoD.
const intelErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) =>
  e instanceof IntelError ? c.json({ error: e.message }, e.status as 400) : c.json({ error: String((e as Error).message) }, 500);
app.get("/competitor/dominasi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await dominasiWilayah(Number(c.req.query("hari") ?? 365)));
});
app.post("/competitor/dominan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const body = (await c.req.json()) as Record<string, unknown>;
    return c.json(await setDominan(await scopeOf(c), body, typeof body.oleh === "string" ? body.oleh : null));
  } catch (e) { return intelErr(c, e); }
});

// ── Plan & Report dashboard (replikasi WRG-CRM Adminator) ──
app.get("/report/range-default", (c) => c.json(defaultRange()));

app.get("/report/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json(await reportSummary(from, to));
});

app.get("/report/per-orang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  const rows = await reportPerOrang(from, to);
  return c.json({ from, to, count: rows.length, rows });
});

// F64 — compliance rate per AM (on-time/telat/miss atas hari-kerja diharapkan).
app.get("/report/compliance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, ...(await reportCompliance(from, to)) });
});

// F178 — rekap disiplin #Plan/#Report per AM untuk HRD (bolong/hari sama/telat,
// plan tepat, plan bareng report, bolong beruntun, nilai). BFF menggerbangnya
// dengan fitur `disiplin-am`; catch-all /api/report/* menolak path ini.
app.get("/report/disiplin-am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, ...(await reportDisiplinAm(from, to)) });
});

app.get("/report/per-divisi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, rows: await reportPerDivisi(from, to) });
});

app.get("/report/per-cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, rows: await reportPerCabang(from, to) });
});

app.get("/report/per-hod", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, rows: await reportPerHod(from, to) });
});

app.get("/report/daily-trend", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, days: await reportDailyTrend(from, to) });
});

app.get("/report/drilldown", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const amId = c.req.query("am_id");
  if (!amId) return c.json({ error: "am_id wajib" }, 400);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, detail: await reportDrilldown(amId, from, to) });
});

// Detail plan kunjungan SEMUA AM (buat export Excel detail).
app.get("/report/detail", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  return c.json({ from, to, detail: await reportDetailAll(from, to) });
});

// Sales Calendar: agregat plan/report per (tanggal, AM) + libur + katalog AM
// untuk filter. from/to = rentang grid kalender (mis. awal–akhir 6 minggu).
// Ber-scope row-level: AM = kalendernya sendiri, HoD = cabang timnya.
app.get("/report/calendar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = parseRange(c.req.query("from"), c.req.query("to"));
  const amId = c.req.query("am_id") || undefined;
  const cabang = c.req.query("cabang") || undefined;
  return c.json(await reportCalendar(from, to, amId, cabang, await resolveScope(c.req.header("x-user-id"))));
});

// Drilldown harian Sales Calendar: per-AM + daftar plan (customer/hasil).
app.get("/report/calendar/day", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const date = c.req.query("date") || defaultRange().today;
  const amId = c.req.query("am_id") || undefined;
  const cabang = c.req.query("cabang") || undefined;
  return c.json(await reportCalendarDay(date, amId, cabang, await resolveScope(c.req.header("x-user-id"))));
});

// Push WA nudge ke satu AM (dari panel reminder dashboard). Stub di dev.
app.post("/report/reminders/push", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_id?: string; kind?: string; date?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id) return c.json({ error: "am_id wajib" }, 400);
  const kind = (["am", "todo", "zero"] as const).includes(body.kind as "am" | "todo" | "zero")
    ? (body.kind as "am" | "todo" | "zero")
    : "am";
  const date = body.date || defaultRange().today;
  const r = await pushReminderToAm(body.am_id, kind, date);
  return c.json(r, r.sent ? 200 : 502);
});

app.get("/report/reminders-pending", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const date = c.req.query("date") || defaultRange().today;
  return c.json(await reportRemindersPending(date));
});

// Sales Performance (revenue dari accurate_invoice). Default = year-to-date.
app.get("/sales/revenue", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = salesRange(c.req.query("from"), c.req.query("to"));
  return c.json(await reportRevenue(from, to));
});

// Revenue-by-stream (WatchPoint kartu Fafa): revenue per lini produk.
// ?periode=YYYY-MM (menang atas from/to), atau ?from=&to=. Default bulan berjalan.
// Balikan `ringkasan` memuat cakupan klasifikasi & selisih terhadap netto invoice —
// tampilkan keduanya di UI, jangan cuma daftar lininya.
app.get("/reports/revenue-by-stream", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = streamRange(c.req.query("periode"), c.req.query("from"), c.req.query("to"));
  return c.json(await reportRevenueByStream(from, to));
});

// Kartu Sales Performance: target vs realisasi per periode (YTD/kuartal/bulan) +
// breakdown region. Periodik relatif "hari ini" (asOf opsional, YYYY-MM-DD).
app.get("/sales/performance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await reportSalesPerformance(c.req.query("asOf")));
});

// Ringkasan WA "Sales Area Performance" — susun/kirim manual. Sengaja TANPA route BFF
// (bisa mengirim WA ke grup): hanya operator via service token. body:
// {dry_run?, target?, as_of?, paksa?}. DEFAULT dry_run=true.
app.post("/sales/performance/ringkasan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { dry_run?: boolean; target?: string; as_of?: string; paksa?: boolean } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(await runRingkasanSalesArea({ dryRun: body.dry_run !== false, target: body.target, asOf: body.as_of, paksa: body.paksa === true }));
});

// Sales Targets (menu Admin → Sales Targets). BFF-trusted; role-guard di web.
app.get("/sales/targets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const year = Number(c.req.query("year")) || new Date().getUTCFullYear();
  return c.json({ year, rows: await listTargets(year) });
});
app.put("/sales/targets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { year?: number; entries?: { period?: string; region?: string; target?: number }[] } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const year = Number(b.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return c.json({ error: "year tidak valid" }, 400);
  const PERIODS = ["year", "quarter", "month"];
  const REGIONS = ["East", "West"];
  const entries = (b.entries ?? [])
    .filter((e) => PERIODS.includes(String(e.period)) && REGIONS.includes(String(e.region)) && Number.isFinite(Number(e.target)))
    .map((e) => ({ period: e.period as "year" | "quarter" | "month", region: e.region as "East" | "West", target: Math.max(0, Number(e.target)) }));
  return c.json(await upsertTargets(year, entries));
});

// Target per Cabang (tahunan, migration 047). Region turunan dari hod_territory.
app.get("/sales/targets/cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const year = Number(c.req.query("year")) || new Date().getUTCFullYear();
  return c.json({ year, rows: await listCabangTargets(year) });
});
app.put("/sales/targets/cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { year?: number; entries?: { cabang?: string; target?: number }[] } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const year = Number(b.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return c.json({ error: "year tidak valid" }, 400);
  const entries = (b.entries ?? [])
    .filter((e) => String(e.cabang ?? "").trim() !== "" && Number.isFinite(Number(e.target)))
    .map((e) => ({ cabang: String(e.cabang), target: Math.max(0, Number(e.target)) }));
  return c.json(await upsertCabangTargets(year, entries));
});

// Target per AM (tahunan, migration 047). Region turunan dari cabang AM.
app.get("/sales/targets/am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const year = Number(c.req.query("year")) || new Date().getUTCFullYear();
  const [rows, candidates] = await Promise.all([listAmTargets(year), listAmCandidates(year)]);
  return c.json({ year, rows, candidates });
});
app.put("/sales/targets/am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { year?: number; entries?: { am_id?: string; target?: number; target_customer?: number }[] } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const year = Number(b.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return c.json({ error: "year tidak valid" }, 400);
  const entries = (b.entries ?? [])
    .filter((e) => String(e.am_id ?? "").trim() !== "" && Number.isFinite(Number(e.target)))
    .map((e) => ({
      am_id: String(e.am_id),
      target: Math.max(0, Number(e.target)),
      // Tak dikirim → undefined (biarkan nilai lama), bukan 0 (menghapus target).
      target_customer: Number.isFinite(Number(e.target_customer)) ? Math.max(0, Number(e.target_customer)) : undefined,
    }));
  return c.json(await upsertAmTargets(year, entries));
});
app.delete("/sales/targets/am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const year = Number(c.req.query("year")) || new Date().getUTCFullYear();
  const am_id = String(c.req.query("am_id") ?? "").trim();
  if (!am_id) return c.json({ error: "am_id wajib" }, 400);
  return c.json(await deleteAmTarget(year, am_id));
});

// Dashboard Sales Overview (gabungan) — KPI+delta, tren, breakdown, recent, low-stock, AR.
app.get("/dashboard/overview", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = salesRange(c.req.query("from"), c.req.query("to"));
  return c.json(await salesOverview(from, to));
});

// ── F127 Sales Analytics (multi-dimensi; row-level scope via x-user-id) ──
// BFF tepercaya meneruskan identitas user lewat header x-user-id → resolveScope
// (AM → data sendiri). Feature-permission `sales-analytics` dijaga di web BFF.
const scopeOf = (c: { req: { header: (k: string) => string | undefined } }) =>
  resolveScope(c.req.header("x-user-id"));

// Infografis "Sales Area Performance" (/sales-analytics/area) — angka seluruh
// perusahaan + per sales, jadi scope AM (amOnly) DITOLAK. ?as_of=YYYY-MM-DD.
app.get("/sales-analytics/area", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const sc = await scopeOf(c);
  if (sc.amOnly) return c.json({ error: "khusus HoD / Direktur" }, 403);
  const asOf = c.req.query("as_of");
  return c.json(await infografisSalesArea(asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : undefined));
});
app.get("/sales-analytics/overview", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsOverview(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
// F72 E-Catalog Recovery Watch — faskes e-katalog (faktur ber-awalan PJE) per
// status hari-sejak-terakhir + tren bulanan. Tidak ikut filter tanggal tab lain:
// statusnya selalu "per hari ini".
app.get("/sales-analytics/ecatalog", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await ecatalogWatch(await scopeOf(c)));
});
// Pipeline Authenticity (F4 SXR) — status keaslian tiap deal terbuka & Won ≤180 hari
// (kunjungan, lama di tahap, faktur sesudah Won, bukti foto/geotag). Ber-scope sama
// dengan Pipeline; tak ikut filter tanggal tab lain (selalu "per hari ini").
app.get("/sales-analytics/keaslian", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await keaslianPipeline(await scopeOf(c)));
});

// F90 #ORDER — antrean pesanan AM (migrasi 239, repo/order-wa.ts). Ber-scope x-user-id (AM =
// pesanannya, HoD = cabangnya, admin/Admin Sales berizin = semua). Gerbang menu di BFF.
const orderErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof OrderError) return c.json({ error: e.message, field: e.field }, e.status);
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  console.error("[order-wa]", (e as Error).message);
  return c.json({ error: "gagal memproses pesanan" }, 500);
};
app.get("/order-wa", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const st = c.req.query("status");
  try { return c.json(await daftarOrder(await scopeOf(c), st && ["draft", "antrean", "diproses", "selesai", "batal"].includes(st) ? st : undefined)); } catch (e) { return orderErr(c, e); }
});
app.patch("/order-wa/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== "object") throw new OrderError(400, "body bukan JSON object yang sah");
    return c.json(await ubahStatusOrder(c.req.param("id"), { status: String(b.status ?? ""), so_number: b.so_number ? String(b.so_number) : null,
      alasan: b.alasan ? String(b.alasan) : null, catatan: b.catatan ? String(b.catatan) : null }, String(b.oleh ?? "").trim() || "admin"));
  } catch (e) { return orderErr(c, e); }
});

// F155 Bon Sparepart Teknisi (migrasi 253, repo/bon-sparepart.ts). Gerbang menu/izin di BFF
// (/api/bon-sparepart, requireFeature "/bon-sparepart"); pelaku `oleh` dari sesi BFF. Tanpa scope baris:
// pembacanya tim gudang/Aftersales/admin.
const bonErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof BonError) return c.json({ error: e.message, field: e.field }, e.status);
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  console.error("[bon-sparepart]", (e as Error).message);
  return c.json({ error: "gagal memproses bon" }, 500);
};
app.get("/bon-sparepart", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const st = c.req.query("status");
  try { return c.json(await daftarBon(st && ["dibuat", "dilaporkan", "selesai", "batal"].includes(st) ? st : undefined)); } catch (e) { return bonErr(c, e); }
});
app.get("/bon-sparepart/sparepart", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ rows: await cariSparepart(String(c.req.query("q") ?? ""), 10) }); } catch (e) { return bonErr(c, e); }
});
app.get("/bon-sparepart/:id/sj-kandidat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = c.req.param("id");
  if (!/^\d{1,12}$/.test(id)) return c.json({ error: "id tidak valid" }, 400);
  try { return c.json({ rows: await kandidatSj(Number(id)) }); } catch (e) { return bonErr(c, e); }
});
app.post("/bon-sparepart", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== "object") throw new BonError(400, "body bukan JSON object yang sah");
    const item = Array.isArray(b.item) ? (b.item as Record<string, unknown>[]).map((i) => ({ item_id: Number(i?.item_id), qty: Number(i?.qty) })) : [];
    return c.json(await buatBonGudang({ teknisi_id: String(b.teknisi_id ?? ""), item, customer_nama: b.customer_nama ? String(b.customer_nama) : null,
      catatan: b.catatan ? String(b.catatan) : null }, String(b.oleh ?? "").trim() || "admin"), 201);
  } catch (e) { return bonErr(c, e); }
});
app.post("/bon-sparepart/rekonsiliasi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ ditautkan: await rekonsiliasiBon() }); } catch (e) { return bonErr(c, e); }
});
app.patch("/bon-sparepart/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== "object") throw new BonError(400, "body bukan JSON object yang sah");
    const oleh = String(b.oleh ?? "").trim() || "admin";
    if (b.aksi === "batal") return c.json(await batalkanBon(c.req.param("id"), String(b.alasan ?? ""), oleh));
    if (b.aksi === "tautkan") return c.json(await tautkanSjManual(c.req.param("id"), String(b.sj_number ?? ""), oleh));
    throw new BonError(400, "aksi harus batal atau tautkan", "aksi");
  } catch (e) { return bonErr(c, e); }
});

// F154 Jadwal Kunjungan Rutin Teknisi (migrasi 235, repo/jadwal-teknisi.ts). Gerbang
// menu/izin di BFF (/api/jadwal-teknisi, requireFeature "/jadwal-teknisi"); pelaku
// `oleh` dari sesi BFF. Tanpa scope baris: pembacanya HoD Aftersales/admin.
const jadwalErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof JadwalError) return c.json({ error: e.message, field: e.field }, e.status);
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  console.error("[jadwal-teknisi]", (e as Error).message);
  return c.json({ error: "gagal memproses jadwal teknisi" }, 500);
};
const bodyJadwal = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new JadwalError(400, "body bukan JSON object yang sah");
  return b as Record<string, unknown>;
};
const olehJadwal = (b: Record<string, unknown>): string => String(b.oleh ?? "").trim() || "sistem";
app.get("/jadwal-teknisi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await jadwalBulan(c.req.query("bulan") || bulanDepan())); } catch (e) { return jadwalErr(c, e); }
});
app.get("/jadwal-teknisi/pratinjau", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pratinjauJadwal(c.req.query("bulan") || bulanDepan())); } catch (e) { return jadwalErr(c, e); }
});
app.post("/jadwal-teknisi/susun", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { const b = await bodyJadwal(c); return c.json(await susunDraft(String(b.bulan ?? ""), olehJadwal(b))); } catch (e) { return jadwalErr(c, e); }
});
app.post("/jadwal-teknisi/terbit", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { const b = await bodyJadwal(c); return c.json(await terbitkan(String(b.bulan ?? ""), olehJadwal(b))); } catch (e) { return jadwalErr(c, e); }
});
app.post("/jadwal-teknisi/baris", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyJadwal(c);
    return c.json(await tambahManual({ bulan: String(b.bulan ?? ""), account_id: Number(b.account_id), tanggal: String(b.tanggal ?? ""),
      teknisi_id: b.teknisi_id ? String(b.teknisi_id) : null, catatan: b.catatan ? String(b.catatan) : null }, olehJadwal(b)), 201);
  } catch (e) { return jadwalErr(c, e); }
});
app.patch("/jadwal-teknisi/baris/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyJadwal(c);
    const ubah: Parameters<typeof ubahBaris>[1] = {};
    if (b.tanggal !== undefined) ubah.tanggal = String(b.tanggal);
    if (b.teknisi_id !== undefined) ubah.teknisi_id = b.teknisi_id ? String(b.teknisi_id) : null;
    if (b.status !== undefined) ubah.status = String(b.status);
    if (b.catatan !== undefined) ubah.catatan = b.catatan ? String(b.catatan) : null;
    return c.json(await ubahBaris(c.req.param("id"), ubah, olehJadwal(b)));
  } catch (e) { return jadwalErr(c, e); }
});
app.get("/jadwal-teknisi/wilayah", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await daftarWilayah()); } catch (e) { return jadwalErr(c, e); }
});
app.put("/jadwal-teknisi/wilayah", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { const b = await bodyJadwal(c); return c.json(await setWilayah(String(b.wilayah ?? ""), b.teknisi_id ? String(b.teknisi_id) : null, olehJadwal(b))); } catch (e) { return jadwalErr(c, e); }
});
// F154 334: interval PM per tipe alat & per alat.
app.get("/jadwal-teknisi/interval", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await daftarIntervalPm()); } catch (e) { return jadwalErr(c, e); }
});
app.put("/jadwal-teknisi/interval-tipe", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyJadwal(c);
    return c.json(await setIntervalTipe(String(b.type_alat ?? ""), b.interval_bulan == null || b.interval_bulan === "" ? null : Number(b.interval_bulan), olehJadwal(b)));
  } catch (e) { return jadwalErr(c, e); }
});
app.put("/jadwal-teknisi/interval-alat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyJadwal(c);
    return c.json(await setIntervalAlat(Number(b.kso_asset_id), b.interval_bulan == null || b.interval_bulan === "" ? null : Number(b.interval_bulan), b.catatan ? String(b.catatan) : null, olehJadwal(b)));
  } catch (e) { return jadwalErr(c, e); }
});
app.get("/jadwal-teknisi/frekuensi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ faskes: await daftarFrekuensi() }); } catch (e) { return jadwalErr(c, e); }
});
app.put("/jadwal-teknisi/frekuensi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await bodyJadwal(c);
    return c.json(await setFrekuensi(Number(b.account_id), b.interval_bulan == null || b.interval_bulan === "" ? null : Number(b.interval_bulan), b.catatan ? String(b.catatan) : null, olehJadwal(b)));
  } catch (e) { return jadwalErr(c, e); }
});
app.get("/sales-analytics/per-am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsPerAm(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
app.get("/sales-analytics/per-am/:amId/drilldown", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await analyticsPerAmDrilldown(c.req.param("amId"), c.req.query("from"), c.req.query("to"), await scopeOf(c)));
  } catch (e) {
    const status = (e as { status?: number }).status === 403 ? 403 : 500;
    return c.json({ error: (e as Error).message }, status);
  }
});
app.get("/sales-analytics/per-produk", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsPerProduk(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
app.get("/sales-analytics/per-pengadaan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsPerPengadaan(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
app.get("/sales-analytics/per-cabang", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsPerCabang(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
app.get("/sales-analytics/per-customer", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsPerCustomer(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
// Ekspor detail faktur per baris barang (XLSX) — periode + row-level scope sama dgn tab lain.
app.get("/sales-analytics/detail-faktur.xlsx", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await detailFakturXlsx(c.req.query("from"), c.req.query("to"), await scopeOf(c));
  return c.body(new Uint8Array(r.buf), 200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": `attachment; filename="${r.nama.replace(/[^\w.-]/g, "_")}"`,
    "cache-control": "private, no-store",
  });
});
app.get("/sales-analytics/trending", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await analyticsTrending(c.req.query("from"), c.req.query("to"), await scopeOf(c)));
});
// Pacing sbg tab Sales Analytics (berbasis tahun, bukan from/to). Ber-scope
// row-level: AM = target/actual sendiri, HoD = AM & cabang timnya.
app.get("/sales-analytics/pacing", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await targetPacing(Number(c.req.query("year")) || undefined, await scopeOf(c)));
});
// Kinerja Saya — AR aging ber-scope (AM=piutang sendiri, HoD=tim, admin=semua).
app.get("/sales-analytics/my-ar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getMyArAging(await scopeOf(c), c.req.query("from"), c.req.query("to")));
});
// Pipeline report (F127 tab "Pipeline"): funnel/forecast/win-loss dari `deal`, row-level scope.
app.get("/sales-analytics/pipeline", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getPipelineReport(await scopeOf(c)));
});
// Leaderboard AM (F127 tab "Leaderboard"): ranking per-AM dari `deal`, row-level scope.
app.get("/sales-analytics/leaderboard", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getPipelineLeaderboard(await scopeOf(c)));
});

// ── F66 NPK Engine (per HoD per semester; row-level scope via x-user-id) ──
// Formula SK Pasal 3 (npk-calc.ts). Feature-permission `npk`/`npk-self` + gate
// identitas (admin/hod_key) dijaga di web BFF. Compute = tulis → butuh service-token.
const npkParams = (c: { req: { query: (k: string) => string | undefined } }): { year: number; period: Period } => {
  const cur = currentPeriod();
  const year = Number(c.req.query("year")) || cur.year;
  const p = (c.req.query("period") ?? "").toUpperCase();
  const period: Period = p === "S1" || p === "S2" ? (p as Period) : cur.period;
  return { year, period };
};

// Isi kpi_measurement dari data operasional. GET = pratinjau (tak menulis),
// POST = terapkan. Keduanya butuh x-service-token: ini pekerjaan ops, bukan
// aksi pengguna — tak ada rute BFF-nya, dan memang tak perlu.
app.get("/kpi/measure", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const svc = process.env.API_SERVICE_TOKEN;
  if (svc && c.req.header("x-service-token") !== svc) return c.json({ error: "forbidden" }, 403);
  const period = c.req.query("period");
  if (!period) return c.json({ error: "query period=YYYY-MM wajib" }, 400);
  try {
    return c.json(await hitungKpiBulan(period));
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "gagal" }, 400);
  }
});

app.post("/kpi/measure", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const svc = process.env.API_SERVICE_TOKEN;
  if (svc && c.req.header("x-service-token") !== svc) return c.json({ error: "forbidden" }, 403);
  const period = c.req.query("period");
  if (!period) return c.json({ error: "query period=YYYY-MM wajib" }, 400);
  try {
    return c.json(await terapkanKpiBulan(period));
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "gagal" }, 400);
  }
});

app.post("/npk/compute", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const svc = process.env.API_SERVICE_TOKEN;
  if (svc && c.req.header("x-service-token") !== svc) return c.json({ error: "forbidden" }, 403);
  const { year, period } = npkParams(c);
  return c.json(await computeNpk({ year, period }));
});

app.get("/npk/scores", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { year, period } = npkParams(c);
  return c.json(await getNpkScores(await scopeOf(c), year, period));
});

app.get("/npk/scores/:userId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { year, period } = npkParams(c);
  try {
    return c.json(await getNpkDetail(await scopeOf(c), c.req.param("userId"), year, period));
  } catch (e) {
    const status = (e as { status?: number }).status ?? 500;
    return c.json({ error: (e as Error).message }, status as 403 | 404 | 500);
  }
});

// ── F66 NPK level AM/Sales (078) — formula SK yang sama, subjek = master_user.am_id.
// Role gate ada di lapisan data (repo/npk-am.ts visibleAms): admin & HoD → semua AM;
// staff AM → hanya dirinya; selain itu kosong. Rute /npk/am/* sengaja TIDAK bentrok
// dengan /npk/scores/:userId (prefix beda), jadi urutan registrasi tak jadi soal.
app.post("/npk/am/compute", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const svc = process.env.API_SERVICE_TOKEN;
  if (svc && c.req.header("x-service-token") !== svc) return c.json({ error: "forbidden" }, 403);
  const { year, period } = npkParams(c);
  return c.json(await computeNpkAm({ year, period }));
});

app.get("/npk/am/scores", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { year, period } = npkParams(c);
  return c.json(await getNpkAmScores(await scopeOf(c), year, period));
});

app.get("/npk/am/scores/:ref", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { year, period } = npkParams(c);
  try {
    return c.json(await getNpkAmDetail(await scopeOf(c), c.req.param("ref"), year, period));
  } catch (e) {
    const status = (e as { status?: number }).status ?? 500;
    return c.json({ error: (e as Error).message }, status as 403 | 404 | 500);
  }
});

// ── F67 Insentif (093/094) — model console_v2, unit hitung PER TRANSAKSI ──
//
// Aturan akses hidup di lapisan data (repo/insentif.ts resolveVisibleAms), SATU definisi:
// admin/superuser → semua; HoD → AM di cabang timnya; staff AM → dirinya saja; tanpa
// identitas → TERTUTUP. Fail-closed, beda dari menu analitik lain: ini angka penghasilan
// orang, jadi panggilan ber-service-token TANPA x-user-id pun tidak dapat baris siapa pun.
const insentifPeriode = (c: { req: { query: (k: string) => string | undefined } }): string => {
  const p = (c.req.query("periode") ?? "").trim();
  if (/^\d{4}-\d{2}$/.test(p)) return p;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const insentifErr = (e: unknown) => ({
  status: ((e as { status?: number }).status ?? 500) as 403 | 404 | 500,
  body: { error: (e as Error).message },
});

app.get("/insentif/self", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await getInsentifSelf(await scopeOf(c), insentifPeriode(c)));
  } catch (e) {
    const { status, body } = insentifErr(e);
    return c.json(body, status);
  }
});

app.get("/insentif/list", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await getInsentifList(await scopeOf(c), insentifPeriode(c)));
  } catch (e) {
    const { status, body } = insentifErr(e);
    return c.json(body, status);
  }
});

// Effort & Presales per AM per bulan (184). Dipakai sebagai pengali insentif, jadi
// wewenangnya sama dengan penandaan lead: tim/semua, bukan AM sendiri. Menyetelnya
// langsung memicu hitung ulang periode AM itu (lihat setEffort).
app.get("/insentif/effort", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await listInsentifEffort(await scopeOf(c), insentifPeriode(c)));
  } catch (e) {
    const { status, body } = insentifErr(e);
    return c.json(body, status);
  }
});

app.post("/insentif/effort", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = (await c.req.json().catch(() => ({}))) as {
    am_id?: string; effort?: number; presales?: number; catatan?: string;
  };
  const amId = String(body.am_id ?? "").trim();
  if (!amId) return c.json({ error: "am_id wajib" }, 400);
  const effort = Number(body.effort);
  const presales = Number(body.presales ?? 0);
  if (!Number.isFinite(effort) || !Number.isFinite(presales)) {
    return c.json({ error: "effort & presales harus angka" }, 400);
  }
  try {
    return c.json(await setInsentifEffort(await scopeOf(c), {
      amId, periode: insentifPeriode(c), effort, presales, catatan: body.catatan ?? null,
    }));
  } catch (e) {
    const { status, body: err } = insentifErr(e);
    return c.json(err, status);
  }
});

// Hitung ulang satu periode. Operasi ops.
//
// Pagar yang SELALU berlaku: superuser (dari sesi via x-user-id). Pagar service-token
// hanya aktif bila API_SERVICE_TOKEN di-set — mengikuti pola rumah (lihat baris 342 dan
// endpoint ops lain), supaya dev tanpa token tetap bisa dipakai. Jadi di lingkungan
// tanpa token, yang menjaga endpoint ini adalah superuser SAJA; jangan membaca komentar
// ini sebagai "wajib dua-duanya".
// apply=false (default) = pratinjau, tak menulis apa pun.
app.post("/insentif/compute", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const svc = process.env.API_SERVICE_TOKEN;
  if (svc && c.req.header("x-service-token") !== svc) return c.json({ error: "forbidden" }, 403);
  const scope = await scopeOf(c);
  if (!scope.superuser) return c.json({ error: "forbidden" }, 403);
  const body = (await c.req.json().catch(() => ({}))) as {
    periode_hpp?: string;
    am_ids?: unknown;
    effort?: Record<string, { effort: number; presales: number }>;
    apply?: boolean;
    paksa?: boolean;
  };
  // am_ids kosong = SEMUA AM yang punya tier. Sebelumnya berarti "tak menghitung
  // siapa pun" dan endpoint-nya balas nol tanpa keluhan — bentuk gagal-senyap yang
  // paling mahal di fitur ini, karena "0 transaksi" terlihat seperti jawaban.
  const amIds = Array.isArray(body.am_ids) && body.am_ids.length
    ? body.am_ids.map(String)
    : await semuaAmBerTier();
  return c.json(await computeInsentifPeriode({
    periode: insentifPeriode(c),
    periodeHpp: String(body.periode_hpp ?? periodeHppDefault()),
    amIds,
    effortPerAm: new Map(Object.entries(body.effort ?? {})),
    apply: body.apply === true,
    paksa: body.paksa === true,
  }));
});

// Tandai tipe lead satu invoice (HoD/Finance/Direktur). Semua pagar ada di lapisan data
// (setLeadType): level akses, scope baris, larangan menandai baris sendiri, dan status
// rekap yang masih boleh diubah. Endpoint ini sengaja tidak menyimpulkan izin sendiri.
app.post("/insentif/:amId/lead", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = (await c.req.json().catch(() => ({}))) as {
    invoice_no?: string;
    lead_type?: string;
    catatan?: string;
  };
  const invoiceNo = String(body.invoice_no ?? "").trim();
  const leadType = String(body.lead_type ?? "").trim().toUpperCase();
  if (!invoiceNo) return c.json({ error: "invoice_no wajib" }, 400);
  if (!["A", "B", "C"].includes(leadType)) return c.json({ error: "lead_type harus A, B, atau C" }, 400);
  try {
    return c.json(await setInsentifLeadType(await scopeOf(c), {
      amId: c.req.param("amId"),
      periode: insentifPeriode(c),
      invoiceNo,
      leadType: leadType as "A" | "B" | "C",
      catatan: body.catatan ?? null,
    }));
  } catch (e) {
    const { status, body: err } = insentifErr(e);
    return c.json(err, status);
  }
});

// Rantai persetujuan 7 langkah (093 + 183). Langkah 2–5 diputus mesin F11 (270);
// Ajukan & Bayar tetap di modul insentif. Pemisahan kewenangan ditegakkan di DB.
app.get("/insentif/:amId/approval", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await getInsentifApproval(await scopeOf(c), c.req.param("amId"), insentifPeriode(c)));
  } catch (e) {
    const { status, body } = insentifErr(e);
    return c.json(body, status);
  }
});

app.post("/insentif/:amId/approval", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = (await c.req.json().catch(() => ({}))) as { aksi?: string; catatan?: string; step?: number };
  const aksi = String(body.aksi ?? "").trim();
  if (!["maju", "tolak", "buka"].includes(aksi)) {
    return c.json({ error: "aksi harus maju, tolak, atau buka" }, 400);
  }
  try {
    return c.json(await actInsentifApproval(await scopeOf(c), {
      amId: c.req.param("amId"),
      periode: insentifPeriode(c),
      aksi: aksi as AksiApproval,
      catatan: body.catatan ?? null,
      step: Number.isInteger(body.step) ? Number(body.step) : null,
    }));
  } catch (e) {
    const { status, body: err } = insentifErr(e);
    return c.json(err, status);
  }
});

// :amId ditaruh PALING BAWAH supaya tidak menelan /insentif/self & /insentif/list.
app.get("/insentif/:amId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await getInsentifDetail(await scopeOf(c), c.req.param("amId"), insentifPeriode(c)));
  } catch (e) {
    const { status, body } = insentifErr(e);
    return c.json(body, status);
  }
});

// Saved views + threshold alert (per user; butuh x-user-id dari BFF).
const userIdOf = (c: { req: { header: (k: string) => string | undefined } }): string =>
  (c.req.header("x-user-id") ?? "").trim();

app.get("/sales-analytics/views", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  return c.json({ views: await listViews(uid) });
});
app.post("/sales-analytics/views", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  let b = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const r = await saveView(uid, b);
  return r.ok ? c.json(r, 201) : c.json({ error: r.error }, 400);
});
app.delete("/sales-analytics/views/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  return (await deleteView(uid, c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "view tak ditemukan" }, 404);
});

app.get("/sales-analytics/alerts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  return c.json({ alerts: await listAlerts(uid) });
});
app.post("/sales-analytics/alerts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  let b = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  const r = await createAlert(uid, b);
  return r.ok ? c.json(r, 201) : c.json({ error: r.error }, 400);
});
app.patch("/sales-analytics/alerts/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  let b: { active?: boolean } = {};
  try { b = await c.req.json(); } catch { /* opsional */ }
  return (await updateAlert(uid, c.req.param("id"), b)) ? c.json({ ok: true }) : c.json({ error: "alert tak ditemukan" }, 404);
});
app.delete("/sales-analytics/alerts/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const uid = userIdOf(c);
  if (!uid) return c.json({ error: "x-user-id wajib" }, 401);
  return (await deleteAlert(uid, c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "alert tak ditemukan" }, 404);
});
// Kandidat tujuan notif (grup WA + user) utk form alert.
app.get("/sales-analytics/alert-targets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listAlertTargets());
});

// ── F76 Executive Command Center (Director Dashboard) — agregasi read-only ──
// COMMAND/OUTLET/KPI = level direktur (full company). AM-RADAR ikut scope x-user-id.
app.get("/executive/command", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await execCommand(await scopeOf(c)));
});
// Sales Command Center (#1979) — cockpit HoD per region. Gerbang menu di BFF
// (requireFeature); di sini aturan region: HoD terkunci ke region timnya,
// Direktur/admin/superuser memilih ?region=East|West, selain itu 403.
// Pratinjau rekap WA mingguan kualitas data ke HoD (dry-run, tak mengirim). Region
// mengikuti akses yang sama dengan /sales-command (HoD terkunci ke region timnya).
app.get("/sales-command/rekap-kualitas-pratinjau", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const region = await regionUntukScope(await scopeOf(c), c.req.query("region") ?? null);
    const r = await runRekapKualitas({ dryRun: true, region });
    return c.json(r.regions[0] ?? { region, skipped: "—" });
  } catch (e) {
    if (e instanceof SalesCommandError) return c.json({ error: e.message }, e.status);
    throw e;
  }
});
app.get("/sales-command", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await salesCommand(await scopeOf(c), c.req.query("region") ?? null));
  } catch (e) {
    if (e instanceof SalesCommandError) return c.json({ error: e.message }, e.status);
    throw e;
  }
});

app.get("/executive/am-radar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await execAmRadar(await scopeOf(c)));
});
app.get("/executive/outlet-matrix", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await execOutletMatrix());
});
app.get("/executive/dormant-intel", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await execDormantIntel());
});
app.get("/executive/kpi-baseline", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await execKpiBaseline());
});
app.get("/executive/rotation", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await execRotation(await scopeOf(c)));
});
app.get("/executive/growth-levers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const force = c.req.query("refresh") === "1";
  return c.json(await execGrowthLevers(await scopeOf(c), force));
});

// ── F118 Employee Spine (+ F119 bobot BSC) ──
app.get("/employee-spine/departments", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ departments: await listDepartments() });
});
app.get("/employee-spine/hods", async (c) => c.json({ hods: await getHods() }));
// Master HoD (migrasi 198) — daftar HoD kanonik untuk dropdown/label di web.
// Data tak sensitif (nama + peran); gate login ada di BFF /api/hods.
app.get("/hods", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ hods: await listHodOptions() });
});
app.get("/employee-spine/employees", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ employees: await listEmployees() });
});
app.get("/employee-spine/raci-matrix", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getRaciMatrix());
});
app.get("/employee-spine/voice", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getVoiceAggregate());
});
app.get("/employee-spine/hod-resolution", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getHodResolution());
});
app.get("/employee-spine/org-reporting", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getOrgReporting());
});
// F121 — persist hod_key dari resolver (admin-gated di BFF web).
app.post("/employee-spine/hod-populate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await populateHodKey());
});
app.get("/employee-spine/employees/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const e = await getEmployee(c.req.param("id"));
  return e ? c.json(e) : c.json({ error: "karyawan tak ditemukan" }, 404);
});
// F119b KPI measurement per periode (baca + upsert).
app.get("/employee-spine/employees/:id/measurements", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const period = (c.req.query("period") ?? "").trim();
  if (!period) return c.json({ error: "param 'period' wajib (mis. 2026-07)" }, 400);
  return c.json({ period, measurements: await getMeasurements(c.req.param("id"), period) });
});

// F157b — OKR (divisi + personal) & katalog KPI lintas orang, jadi tab di
// Karyawan 360. Read-only: tidak menambah jalur tulis yang bisa ditembus
// x-service-token lewat BFF catch-all.
app.get("/employee-spine/okr", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await getOkrOverview());
});
app.get("/employee-spine/kpi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const period = (c.req.query("period") ?? "").trim();
  // Divalidasi supaya periode salah ketik balik 400, bukan tabel "belum diukur"
  // semua yang terbaca seperti "memang belum ada pengukuran".
  if (!/^\d{4}-\d{2}$/.test(period)) {
    return c.json({ error: "param 'period' wajib, format YYYY-MM (mis. 2026-09)" }, 400);
  }
  return c.json(await getKpiCatalog(period));
});

// ── F20 E-Catalog/LPSE Compliance Tracker — status klik manual, tak ada hashtag WA ──
app.get("/lpse-tender", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") ?? undefined;
  return c.json({ tenders: await listLpseTenders({ status }) });
});
app.get("/lpse-tender/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const t = await getLpseTender(c.req.param("id"));
  if (!t) return c.json({ error: "tender tidak ditemukan" }, 404);
  return c.json({ tender: t, timeline: await getLpseTenderTimeline(t.id) });
});
app.post("/lpse-tender", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await createLpseTender({ ...body, created_by_user_id: c.req.header("x-user-id") ?? null });
  if ("ok" in result && !result.ok) return c.json({ error: result.error }, 400);
  return c.json({ tender: result }, 201);
});
app.patch("/lpse-tender/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await updateLpseTender(c.req.param("id"), body);
  if ("ok" in result && !result.ok) return c.json({ error: result.error }, 400);
  return c.json({ tender: result });
});
app.post("/lpse-tender/:id/advance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const toStatus = String(body.toStatus ?? "");
  if (!toStatus) return c.json({ error: "toStatus wajib" }, 400);
  const result = await advanceLpseTenderStatus(c.req.param("id"), toStatus, {
    changed_by_user_id: c.req.header("x-user-id") ?? null,
    note: body.note ?? null,
  });
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});
app.post("/lpse-tender/reminder/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // Patuh saklar yang sama dgn cron (scheduler.ts) — dulu pemicu manual tetap
  // mengirim WA walau saklar mati. runLpseTenderReminder tak punya mode dry-run.
  if ((process.env.LPSE_TENDER_REMINDER_ENABLED ?? "false").toLowerCase() !== "true") {
    return c.json({ error: "LPSE_TENDER_REMINDER_ENABLED mati — reminder tidak dijalankan" }, 409);
  }
  return c.json(await runLpseTenderReminder());
});
app.post("/employee-spine/employees/:id/measurements", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { period?: string; items?: MeasurementInput[] };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const period = (body.period ?? "").trim();
  if (!period) return c.json({ error: "field 'period' wajib" }, 400);
  if (!Array.isArray(body.items)) return c.json({ error: "field 'items' wajib array" }, 400);
  return c.json(await saveMeasurements(c.req.param("id"), period, body.items));
});

// ── DOC #KLAIM Invoice Claim OCR (Fase A) — ingestion via WA, review manual ──
// Identitas pemutus klaim dari user login (BFF meneruskan x-user-id). Tanpa
// user (panggilan service-token mentah) → null: keputusan uang wajib punya pelaku.
async function aktorKlaim(userId: string | undefined): Promise<AktorKlaim | null> {
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const scope = await resolveScope(userId);
  if (!scope.userId) return null;
  const eff = await effectivePermissions(userId);
  return {
    userId,
    amId: scope.amId,
    hodKey: scope.hodKey ?? null,
    role: scope.role ?? null,
    superuser: scope.superuser,
    finance: eff.groups.some((g) => g.key === "finance-hod"),
  };
}
app.get("/doc-klaim", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") ?? undefined;
  return c.json({ klaim: await listKlaim(status) });
});
// Input manual via web (buat coba tanpa kirim WA sungguhan) — TANPA OCR.
app.post("/doc-klaim", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await createKlaimManual(body);
  if ("ok" in result && !result.ok) return c.json({ error: result.error }, 400);
  return c.json({ klaim: result }, 201);
});
app.delete("/doc-klaim/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const result = await deleteKlaim(c.req.param("id"));
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});
app.get("/doc-klaim/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const k = await getKlaim(c.req.param("id"));
  return k ? c.json({ klaim: k }) : c.json({ error: "klaim tidak ditemukan" }, 404);
});
// Foto nota klaim. Path diambil dari DB berdasarkan id klaim — klien tak
// pernah mengirim path (beda dari /media?p=, yang menerima path apa pun di
// bawah root). Tetap dicek di dalam MEDIA_ROOTS sebagai lapis kedua.
app.get("/doc-klaim/:id/foto", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const k = await getKlaim(c.req.param("id"));
  if (!k) return c.json({ error: "klaim tidak ditemukan" }, 404);
  if (!k.media_path) return c.json({ error: "klaim ini tanpa foto" }, 404);
  const abs = resolve(k.media_path);
  if (!MEDIA_ROOTS.some((root) => isInsideRoot(abs, root))) {
    return c.json({ error: "foto di luar root media" }, 403);
  }
  try {
    const buf = await readFile(abs);
    const ext = abs.split(".").pop()?.toLowerCase() ?? "";
    return c.body(buf, 200, { "content-type": MIME[ext] ?? "application/octet-stream" });
  } catch {
    return c.json({ error: "berkas foto tak ditemukan di server" }, 404);
  }
});
app.patch("/doc-klaim/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await updateKategori(c.req.param("id"), body.kategori ?? null, c.req.header("x-user-id") ?? null);
  if ("ok" in result && !result.ok) return c.json({ error: result.error }, 400);
  return c.json({ klaim: result });
});
app.post("/doc-klaim/:id/decide", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const decision = body.decision;
  if (decision !== "disetujui" && decision !== "ditolak") return c.json({ error: "decision harus disetujui/ditolak" }, 400);
  const aktor = await aktorKlaim(c.req.header("x-user-id"));
  if (!aktor) return c.json({ error: "hanya user login yang boleh memutus klaim" }, 403);
  const result = await decideKlaim(c.req.param("id"), {
    decision,
    nominal_disetujui: body.nominal_disetujui ?? null,
    catatan: body.catatan ?? null,
  }, aktor);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});
app.post("/doc-klaim/:id/bayar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const aktor = await aktorKlaim(c.req.header("x-user-id"));
  if (!aktor) return c.json({ error: "hanya user login yang boleh menandai dibayar" }, 403);
  const result = await markDibayar(c.req.param("id"), aktor);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});

// ── F-CASHIN Mitigasi Uang Masuk Harian (rekening koran) ─────────────────────
// Ingest lewat dua jalur: WA #KORAN (inbound.ts) dan upload di menu web (POST
// /cashin/upload). Klasifikasi + pencocokan puteran jalan otomatis tiap ingest.
app.post("/cashin/upload", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const files = Array.isArray(body.files) ? body.files : null;
  if (!files || !files.length) {
    return c.json({ error: "field 'files' wajib array berisi {file_nama, pdf_base64}" }, 400);
  }
  // Diproses berurutan, bukan paralel: pencocokan pasangan puteran membaca
  // seluruh baris tanggal itu, jadi dua ingest yang jalan bersamaan bisa
  // saling menimpa hasil pasangannya.
  const hasil = [];
  for (const f of files) {
    if (!f?.pdf_base64) {
      hasil.push({ ok: false, file_nama: f?.file_nama ?? null, error: "pdf_base64 kosong" });
      continue;
    }
    const r = await ingestKoran({
      pdf_base64: String(f.pdf_base64),
      file_nama: f.file_nama ?? null,
      sumber: "web",
    });
    hasil.push("ok" in r && r.ok === true ? r : { ok: false, file_nama: f.file_nama ?? null, error: (r as { error?: string }).error });
  }
  return c.json({ hasil });
});

app.get("/cashin/harian", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const tanggal = c.req.query("tanggal") ?? wibDate();
  return c.json({ ringkasan: await ringkasanHarian(tanggal), statement: await listStatement(tanggal) });
});

app.get("/cashin/resume", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const tanggal = c.req.query("tanggal") ?? wibDate();
  const r = await ringkasanHarian(tanggal);
  return c.json({ tanggal, teks: formatResume(r), ringkasan: r });
});

app.get("/cashin/lines", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(
    await listLine({
      tanggal: c.req.query("tanggal") ?? undefined,
      kategori: c.req.query("kategori") ?? undefined,
      bank_account_id: c.req.query("bank_account_id") ?? undefined,
      q: c.req.query("q") ?? undefined,
      sort: c.req.query("sort") ?? undefined,
      dir: c.req.query("dir") ?? undefined,
      limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
      offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
    }),
  );
});

app.patch("/cashin/lines/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await triageLine(c.req.param("id"), String(body.kategori ?? ""), body.catatan ?? null);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});

app.get("/cashin/accounts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ accounts: await listAccount() });
});

app.patch("/cashin/accounts/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await updateAccount(c.req.param("id"), body);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});

// Gerbang konfirmasi Finance (migrasi 178). Resume HANYA sampai ke Direktur
// lewat keputusan 'ya' di sini atau lewat balasan WA — tidak ada jalur ketiga.
app.get("/cashin/resume/daftar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const limit = c.req.query("limit") ? Number(c.req.query("limit")) : undefined;
  return c.json({ resume: await listResume(limit) });
});

// Susun draft resume SEKARANG untuk satu tanggal, tanpa menunggu periode
// hening. Tiga pemakaian nyata: (a) tombol "susun resume" di menu web,
// (b) tanggal yang timernya hilang karena api sempat restart, (c) statement
// yang semuanya masuk lewat unggahan web (tak ada #KORAN yang menjadwalkan
// apa pun). Tanpa ini, tanggal-tanggal itu tak punya jalan menuju resume sama
// sekali kecuali menunggu file baru kebetulan datang.
// Tandai satu rekening NIHIL (tanpa transaksi) untuk satu tanggal — tombol di
// menu /uang-masuk. Jalur kedua selain hashtag WA; penulis datanya SATU
// (nyatakanNihil) supaya kedua jalur tak bisa menyimpang.
app.post("/cashin/statement/nihil", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const label = String(body.label_file ?? "").trim();
  if (!label) return c.json({ error: "field 'label_file' wajib" }, 400);
  // 'oleh' WAJIB — pernyataan nihil tak bisa diverifikasi mesin, jadi ia harus
  // bisa ditelusuri ke orangnya. Penjaga CHECK di migrasi 179 menolak yang kosong.
  const oleh = String(body.oleh ?? "").trim();
  if (!oleh) return c.json({ error: "field 'oleh' wajib (siapa yang menyatakan)" }, 400);
  const r = await nyatakanNihil(label, oleh, { tanggal: body.tanggal ?? null });
  return r.ok ? c.json(r) : c.json(r, 400);
});

app.post("/cashin/resume/draft", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const tanggal = String(body.tanggal ?? "").trim() || wibDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
    return c.json({ error: "field 'tanggal' harus YYYY-MM-DD" }, 400);
  }
  const r = await buatDraftJikaLengkap(tanggal, body.grup_jid ?? null, { paksa: true });
  return c.json({ tanggal, ...r });
});

app.post("/cashin/resume/:kode/putuskan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const keputusan = String(body.keputusan ?? "").toLowerCase();
  if (keputusan !== "ya" && keputusan !== "tidak") {
    return c.json({ error: "field 'keputusan' wajib 'ya' atau 'tidak'" }, 400);
  }
  // 'oleh' WAJIB: kolomnya dipakai sebagai jejak siapa menyetujui angka hari itu.
  // Default anonim akan membuat jejak itu bohong tanpa terlihat bohong.
  const oleh = String(body.oleh ?? "").trim();
  if (!oleh) return c.json({ error: "field 'oleh' wajib (nama/email pemutus)" }, 400);
  const r = await putuskanResume(c.req.param("kode"), keputusan as "ya" | "tidak", oleh, {
    alasan: body.alasan ?? null,
  });
  return r.ok ? c.json(r) : c.json(r, 400);
});

// Catch-up manual pemindai balasan konfirmasi (selain auto dari webhook WA).
app.post("/cashin/konfirmasi/scan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await scanKonfirmasiResume());
});

app.get("/cashin/kelengkapan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const sampai = c.req.query("sampai") ?? wibDate();
  const dari = c.req.query("dari") ?? new Date(new Date(`${sampai}T00:00:00Z`).getTime() - 29 * 86400000).toISOString().slice(0, 10);
  return c.json({ dari, sampai, ...(await matriksKelengkapan(dari, sampai)) });
});

// F118b CRUD core karyawan (gating admin di BFF web).
app.post("/employee-spine/employees", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: EmployeeWrite;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body?.nama?.trim()) return c.json({ error: "field 'nama' wajib" }, 400);
  try { return c.json(await createEmployee(body), 201); } catch (e) {
    if (e instanceof EmployeeInputError) return c.json({ error: e.message }, e.status);
    throw e;
  }
});
app.patch("/employee-spine/employees/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: EmployeeWrite;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body?.nama?.trim()) return c.json({ error: "field 'nama' wajib" }, 400);
  let r: { updated: boolean };
  try { r = await updateEmployee(c.req.param("id"), body); } catch (e) {
    if (e instanceof EmployeeInputError) return c.json({ error: e.message }, e.status);
    throw e;
  }
  return r.updated ? c.json(r) : c.json({ error: "karyawan tak ditemukan" }, 404);
});
// Aktifkan karyawan ke roster bot WA (employee → master_user). Gate admin di BFF.
app.post("/employee-spine/employees/:id/roster", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { role?: string; panggilan?: string; wa_number?: string; posisi?: string; wajib_plan_report?: boolean };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  try { return c.json(await activateRoster(c.req.param("id"), body ?? {}), 201); } catch (e) {
    if (e instanceof EmployeeInputError) return c.json({ error: e.message }, e.status);
    throw e;
  }
});
app.delete("/employee-spine/employees/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteEmployee(c.req.param("id"));
  return r.deleted ? c.json(r) : c.json({ error: "karyawan tak ditemukan" }, 404);
});
// F118c replace sub-koleksi profil (transaksional; KPI id-aware jaga measurement).
app.put("/employee-spine/employees/:id/detail", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: SpineDetail;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const r = await replaceEmployeeDetail(c.req.param("id"), body);
  return r.ok ? c.json(r) : c.json({ error: "karyawan tak ditemukan" }, 404);
});
// Trigger manual evaluasi semua alert aktif (uji/ops) — kirim WA saat transisi ke breach.
app.post("/sales-analytics/alerts/evaluate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await evaluateSalesAlerts());
});

// ── F76 WatchPoint HoD (metric-based, DB-backed + fallback manual) ──
app.get("/watchpoint", async (c) => c.json(await getWatchBoard()));

// F150 tahap 1 — revenue netto per area (cabang + region) vs periode sebelumnya.
// Dipakai tab "Revenue Area" WatchPoint & menu /profitabilitas-area. `hod` (diisi BFF
// dari sesi untuk akses HoD) membatasi ke cabang HoD itu. Biaya/profit belum ada.
app.get("/revenue-area", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(
    await getRevenueArea({ periode: c.req.query("periode"), asOf: c.req.query("asOf"), hodKey: c.req.query("hod") || null, biaya: c.req.query("biaya") === "1" }),
  );
});

// F150 tahap 2 — tarik biaya operasional Accurate (read-only) → biaya_area_baris. N+1 detail.do,
// jadi 202 lalu jalan di latar; hasil di accurate_sync_state entity 'biaya-area'. Body opsional
// { detail_limit }. Gate admin di layer WEB/service-token (bukan endpoint publik).
app.post("/biaya-area/sync", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (!accurateConfigured()) return c.json({ error: "kredensial Accurate tak tersedia" }, 503);
  if (biayaAreaSyncBusy()) return c.json({ ok: false, error: "sinkron biaya area sedang berjalan" }, 409);
  let body: { detail_limit?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  void syncBiayaArea({ detailLimit: body.detail_limit })
    .then((r) => console.log(`[biaya-area] sync manual: ${JSON.stringify(r)}`))
    .catch((e) => console.error("[biaya-area] sync manual gagal:", e));
  return c.json({ ok: true, started: true }, 202);
});

// Terapkan ulang aturan area ke baris tersimpan (setelah kamus kota / override payee berubah). Tanpa Accurate.
app.post("/biaya-area/recompute", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ ok: true, ...(await hitungUlangArea()) });
});

// Kirim ringkasan WatchPoint 1 HoD via WA. Target diisi pemanggil (body.to).
// Pengiriman patuh WA_DRY_RUN (default dry-run → aman, tak kirim live).
app.post("/watchpoint/:hodKey/send-wa", async (c) => {
  const hodKey = c.req.param("hodKey");
  let body: { to?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const to = (body.to ?? "").trim();
  if (!to) return c.json({ error: "field 'to' (nomor/jid WA tujuan) wajib" }, 400);
  const board = await getWatchBoard();
  const hod = board.hods.find((h) => h.key === hodKey);
  if (!hod) return c.json({ error: `HoD '${hodKey}' tidak ditemukan` }, 404);
  const message = formatHodWatchWa(hod, board.asOf);
  const result = await sendViaWaGateway(to, message);
  return c.json({ ...result, hodKey, preview: message }, result.sent ? 200 : 502);
});

// Ubah target / nilai manual satu metric papan "sekarang" (migrasi 080).
// Gate direktur/admin dikerjakan layer WEB (admin-guard.ts) — di sini hanya
// validasi bentuk data + pastikan (hod, metric) memang ada di katalog.
app.put("/watchpoint/metric", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    hod_key?: string; metric_key?: string; actual?: number | null; status?: string | null;
    note?: string | null; target_mode?: string; target_override?: number | null; updated_by?: string | null;
  };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }

  const hodKey = (body.hod_key ?? "").trim();
  const metricKey = (body.metric_key ?? "").trim();
  if (!hodKey || !metricKey) return c.json({ error: "hod_key + metric_key wajib" }, 400);
  if (!findMetricDef(hodKey, metricKey)) {
    return c.json({ error: `metric '${metricKey}' tidak ada pada HoD '${hodKey}'` }, 404);
  }

  const MODES = ["default", "value", "milestone"] as const;
  const targetMode = (body.target_mode ?? "default") as (typeof MODES)[number];
  if (!MODES.includes(targetMode)) return c.json({ error: "target_mode harus default|value|milestone" }, 400);

  const VALID: WatchStatus[] = ["GREEN", "YELLOW", "RED", "NA"];
  const status = body.status == null || body.status === "" ? null : (body.status as WatchStatus);
  if (status !== null && !VALID.includes(status)) return c.json({ error: "status harus GREEN|YELLOW|RED|NA" }, 400);

  const asNum = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
  const actual = asNum(body.actual);
  const targetOverride = asNum(body.target_override);
  if (actual !== null && !Number.isFinite(actual)) return c.json({ error: "actual harus angka" }, 400);
  if (targetOverride !== null && !Number.isFinite(targetOverride)) return c.json({ error: "target_override harus angka" }, 400);
  if (targetMode === "value" && targetOverride === null) {
    return c.json({ error: "target_override wajib diisi saat target_mode='value'" }, 400);
  }

  await upsertWatchMetric({
    hodKey, metricKey, actual, status, note: body.note?.trim() || null,
    targetMode, targetOverride: targetMode === "value" ? targetOverride : null,
    updatedBy: body.updated_by?.trim() || null,
  });
  return c.json({ ok: true });
});

// Hapus baris → target balik ke default kode, nilai manual balik N/A.
app.delete("/watchpoint/metric", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const hodKey = (c.req.query("hod_key") ?? "").trim();
  const metricKey = (c.req.query("metric_key") ?? "").trim();
  if (!hodKey || !metricKey) return c.json({ error: "hod_key + metric_key wajib" }, 400);
  const r = await deleteWatchMetric(hodKey, metricKey);
  return c.json(r, r.deleted ? 200 : 404);
});

// ── F76 WatchPoint — CRUD mapping HoD→cabang (hod_territory) ──
app.get("/watchpoint/territory", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listTerritory();
  return c.json({ count: rows.length, rows });
});

app.post("/watchpoint/territory", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { hod_key?: string; cabang?: string };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const hod = (body.hod_key ?? "").trim();
  const cabang = (body.cabang ?? "").trim();
  if (!hod || !cabang) return c.json({ error: "hod_key + cabang wajib" }, 400);
  return c.json(await createTerritory(hod, cabang), 201);
});

app.put("/watchpoint/territory/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { hod_key?: string; cabang?: string };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const hod = (body.hod_key ?? "").trim();
  const cabang = (body.cabang ?? "").trim();
  if (!hod || !cabang) return c.json({ error: "hod_key + cabang wajib" }, 400);
  try {
    const r = await updateTerritory(c.req.param("id"), hod, cabang);
    return r ? c.json(r) : c.json({ error: "not found" }, 404);
  } catch {
    return c.json({ error: "kombinasi hod_key+cabang sudah ada" }, 409);
  }
});

app.delete("/watchpoint/territory/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteTerritory(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

// ── WatchPoint Weekly — papan per minggu ISO + snapshot + deck PPTX ──
// Minggu default = minggu berjalan (WIB). Query ?year=&week= untuk minggu lain.
function weekParam(c: { req: { query: (k: string) => string | undefined } }): { isoYear: number; isoWeek: number } | null {
  const cur = currentWeek();
  const y = c.req.query("year");
  const w = c.req.query("week");
  if (y === undefined && w === undefined) return cur;
  const isoYear = Number(y ?? cur.isoYear);
  const isoWeek = Number(w ?? cur.isoWeek);
  if (!Number.isInteger(isoYear) || isoYear < 2000 || isoYear > 2100) return null;
  if (!Number.isInteger(isoWeek) || isoWeek < 1 || isoWeek > 53) return null;
  return { isoYear, isoWeek };
}

app.get("/watchpoint/weekly", async (c) => {
  const w = weekParam(c);
  if (!w) return c.json({ error: "year/week tidak valid" }, 400);
  return c.json(await getWeeklyBoard(w.isoYear, w.isoWeek));
});

app.get("/watchpoint/weekly/weeks", async (c) => {
  const back = Number(c.req.query("back") ?? 12);
  return c.json({ rows: await listWeeks(Number.isInteger(back) && back > 0 && back <= 104 ? back : 12) });
});

// Bekukan nilai computed minggu tsb ke tabel (idempoten). Metric manual HoD
// tidak tergilas — lihat snapshotWeek().
app.post("/watchpoint/weekly/snapshot", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { year?: number; week?: number; mode?: string } = {};
  try { body = await c.req.json(); } catch { /* body opsional → minggu berjalan */ }
  const cur = currentWeek();
  const isoYear = Number(body.year ?? cur.isoYear);
  const isoWeek = Number(body.week ?? cur.isoWeek);
  if (!Number.isInteger(isoYear) || !Number.isInteger(isoWeek) || isoWeek < 1 || isoWeek > 53) {
    return c.json({ error: "year/week tidak valid" }, 400);
  }
  // mode 'reconstruct' = isi mundur minggu lampau. Hanya metric capaian periode
  // yang sumbernya menjangkau minggu itu yang dibekukan; ar90/noorder/churn/
  // fia/xsell dilewati karena tak bisa direkonstruksi (lihat snapshotWeek).
  if (body.mode !== undefined && body.mode !== "live" && body.mode !== "reconstruct") {
    return c.json({ error: "mode harus live|reconstruct" }, 400);
  }
  return c.json(await snapshotWeek(isoYear, isoWeek, body.mode === "reconstruct" ? "reconstruct" : "live"));
});

// Input manual HoD untuk satu metric di satu minggu (uptime, lead time, JV, dst).
app.put("/watchpoint/weekly/metric", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    hod_key?: string; metric_key?: string; year?: number; week?: number;
    target?: number | null; actual?: number | null; status?: string | null; note?: string | null;
  };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }

  const hodKey = (body.hod_key ?? "").trim();
  const metricKey = (body.metric_key ?? "").trim();
  if (!hodKey || !metricKey) return c.json({ error: "hod_key + metric_key wajib" }, 400);

  const cur = currentWeek();
  const isoYear = Number(body.year ?? cur.isoYear);
  const isoWeek = Number(body.week ?? cur.isoWeek);
  if (!Number.isInteger(isoYear) || !Number.isInteger(isoWeek) || isoWeek < 1 || isoWeek > 53) {
    return c.json({ error: "year/week tidak valid" }, 400);
  }

  const VALID: WatchStatus[] = ["GREEN", "YELLOW", "RED", "NA"];
  const status = body.status == null || body.status === "" ? null : (body.status as WatchStatus);
  if (status !== null && !VALID.includes(status)) return c.json({ error: "status harus GREEN|YELLOW|RED|NA" }, 400);

  const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
  const actual = num(body.actual);
  const target = num(body.target);
  if (actual !== null && !Number.isFinite(actual)) return c.json({ error: "actual harus angka" }, 400);
  if (target !== null && !Number.isFinite(target)) return c.json({ error: "target harus angka" }, 400);

  await upsertWeeklyMetric({
    hod_key: hodKey, metric_key: metricKey, iso_year: isoYear, iso_week: isoWeek,
    target, actual, status, note: body.note?.trim() || null,
  });
  return c.json({ ok: true });
});

// Hapus input manual → metric balik ke nilai live/snapshot.
app.delete("/watchpoint/weekly/metric", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const w = weekParam(c);
  const hodKey = (c.req.query("hod_key") ?? "").trim();
  const metricKey = (c.req.query("metric_key") ?? "").trim();
  if (!w) return c.json({ error: "year/week tidak valid" }, 400);
  if (!hodKey || !metricKey) return c.json({ error: "hod_key + metric_key wajib" }, 400);
  const r = await deleteWeeklyMetric(hodKey, w.isoYear, w.isoWeek, metricKey);
  return c.json(r, r.deleted ? 200 : 404);
});

// Deck PPTX minggu tsb. ?hod=<key> → deck 1 HoD saja.
app.get("/watchpoint/weekly/pptx", async (c) => {
  const w = weekParam(c);
  if (!w) return c.json({ error: "year/week tidak valid" }, 400);
  const hodKey = c.req.query("hod")?.trim() || undefined;
  const board = await getWeeklyBoard(w.isoYear, w.isoWeek);
  if (hodKey && !board.hods.some((h) => h.key === hodKey)) {
    return c.json({ error: `HoD '${hodKey}' tidak ditemukan` }, 404);
  }
  const buf = await buildWeeklyDeck(board, hodKey);
  const name = hodKey ? weeklyDeckFilename(board).replace(".pptx", `-${hodKey}.pptx`) : weeklyDeckFilename(board);
  return c.body(new Uint8Array(buf), 200, {
    "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "content-disposition": `attachment; filename="${name}"`,
    "cache-control": "no-store",
  });
});

// Kirim ringkasan WatchPoint mingguan 1 HoD via WA (patuh WA_DRY_RUN).
app.post("/watchpoint/weekly/:hodKey/send-wa", async (c) => {
  const hodKey = c.req.param("hodKey");
  let body: { to?: string; year?: number; week?: number };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const to = (body.to ?? "").trim();
  if (!to) return c.json({ error: "field 'to' (nomor/jid WA tujuan) wajib" }, 400);

  const cur = currentWeek();
  const isoYear = Number(body.year ?? cur.isoYear);
  const isoWeek = Number(body.week ?? cur.isoWeek);
  if (!Number.isInteger(isoYear) || !Number.isInteger(isoWeek) || isoWeek < 1 || isoWeek > 53) {
    return c.json({ error: "year/week tidak valid" }, 400);
  }

  const board = await getWeeklyBoard(isoYear, isoWeek);
  const hod = board.hods.find((h) => h.key === hodKey);
  if (!hod) return c.json({ error: `HoD '${hodKey}' tidak ditemukan` }, 404);
  const message = formatWeeklyHodWa(board, hod);
  const result = await sendViaWaGateway(to, message);
  return c.json({ ...result, hodKey, week: board.label, preview: message }, result.sent ? 200 : 502);
});

// ── Price Book (F142) — katalog harga produk KEAGENAN per periode ───────────
// Isi tabel dari importer scripts/db/import_pricebook.py (data tidak di repo).
// Gate akses ada di BFF (apps/web /api/pricebook/*): katalog utk semua user
// berizin, ringkasan hanya Direktur/admin.
app.get("/pricebook/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const rows = await listPricebookItems({
    periode: q.periode, lini: q.lini, brand: q.brand, kategori: q.kategori,
    q: q.q, limit: q.limit ? Number(q.limit) : undefined,
    efektif: q.efektif === "1",
  });
  return c.json({ count: rows.length, rows });
});

app.get("/pricebook/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await pricebookSummary(c.req.query("periode") || undefined));
});

app.get("/pricebook/outside", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const rows = await outsideKeagenan({
    periode: q.periode, q: q.q, limit: q.limit ? Number(q.limit) : undefined,
  });
  return c.json({ count: rows.length, rows });
});

app.get("/pricebook/periode", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await pricebookPeriode() });
});

// Lapisan Pricelist Setup (migrasi 073): HPP, margin turunan & klasifikasi per SKU.
// INTERNAL — gate-nya di halaman /pricelist/setup (canEditPricelistSetup:
// HoD Business / Purchasing / admin). JANGAN dipakai halaman AM: /pricebook yang
// dilihat sales tidak boleh menyentuh endpoint ini.
app.get("/pricebook/setup", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const periode = q.periode || undefined;
  const [rows, ringkas] = await Promise.all([
    listPricebookSetup({ periode, q: q.q, lini: q.lini, limit: q.limit ? Number(q.limit) : undefined }),
    pricebookSetupSummary(periode),
  ]);
  return c.json({ count: rows.length, rows, ringkas });
});

// Konversi satuan HPP (migrasi 309) — Setup Harga › "Konversi satuan HPP". HPP kemasan
// price book → HPP per satuan faktur Accurate, dipakai F150/F67/F6 lewat hpp_item_satuan.
// Gate di BFF (apps/web /api/hpp-konversi: Finance + HoD Business/Purchasing + admin);
// `oleh` diisi BFF dari sesi. Memuat HPP — jangan dipanggil halaman AM.
app.get("/hpp-konversi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  return c.json(await daftarHppKonversi({
    hari: q.hari ? Number(q.hari) || undefined : undefined,
    limit: q.limit ? Number(q.limit) || undefined : undefined,
  }));
});

app.put("/hpp-konversi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object") return c.json({ error: "invalid JSON body" }, 400);
  const v = validasiHppKonversi(b as Record<string, unknown>);
  if (!v.ok) return c.json({ error: v.error }, 400);
  const oleh = typeof (b as Record<string, unknown>).oleh === "string" ? String((b as Record<string, unknown>).oleh) : null;
  const r = await simpanHppKonversi(v.v, oleh);
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 400);
});

app.delete("/hpp-konversi/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const itemId = Number(c.req.param("itemId"));
  if (!Number.isSafeInteger(itemId) || itemId <= 0) return c.json({ error: "item_id tidak valid" }, 400);
  const ok = await hapusHppKonversi(itemId);
  // Baris hilang bersama jejaknya → catat siapa yang menghapus di log.
  console.log(`[hpp-konversi] hapus item ${itemId} oleh ${c.req.query("oleh") ?? "?"}: ${ok ? "ok" : "tak ada"}`);
  return ok ? c.json({ ok: true }) : c.json({ error: "konversi tidak ditemukan" }, 404);
});

// ── Simulator KSO (migrasi 074) — master alat, reagen & parameter ───────────
// Isi tabel dari importer scripts/db/import_kso_master.py (data tidak di repo).
// Read-only: perhitungan running cost jalan di browser (apps/web/src/lib/kso/
// formula.ts) karena user mengubah harga & jumlah test terus-menerus saat
// menyusun penawaran — bolak-balik ke server tiap ketikan tidak masuk akal.
// Gate akses ada di BFF (apps/web /api/kso/*).
app.get("/kso/master", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await ksoMaster());
});

// F145 kelola harga beli (migrasi 264, Pedoman Komite KSO Forum v01 Fase B). Izin fitur
// kso-simulator-hargabeli diperiksa di repo dari x-user-id SESI (BFF), bukan dari body.
const hargaBeliErr = (c: Context, e: unknown) => {
  if (e instanceof GalatHargaBeli) return c.json({ error: e.message }, e.status as 400);
  console.error("[kso-harga-beli]", e);
  return c.json({ error: "Gagal memproses harga beli." }, 500);
};
app.get("/kso/harga-beli/akses", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await aksesHargaBeli((c.req.header("x-user-id") ?? "").trim())); } catch (e) { return hargaBeliErr(c, e); }
});
app.get("/kso/harga-beli", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await daftarHargaBeli((c.req.header("x-user-id") ?? "").trim())); } catch (e) { return hargaBeliErr(c, e); }
});
app.post("/kso/harga-beli", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try { return c.json(await simpanHargaBeli((c.req.header("x-user-id") ?? "").trim(), b)); } catch (e) { return hargaBeliErr(c, e); }
});

// Produktivitas aset KSO (view kso_asset_produktivitas_v, migrasi 097-105).
// Menu /kso-produktivitas. Gate akses di BFF (apps/web /api/kso/*) memakai
// canViewKso — sama dengan Simulator.
//
// CATATAN AKSES: gate itu terikat flag fitur 'kso-simulator'. Simulator hanya
// memuat harga alat & reagen; halaman ini memuat REVENUE PER FASKES, yang lebih
// sensitif. Dipakai bersama atas keputusan user 2026-08-18. Kalau kelak perlu
// dipisah, buat flag sendiri dan ganti gate-nya di BFF — endpoint ini tidak
// perlu berubah.
// F73 — kesehatan KSO per faskes (Sehat/Waspada/Kritis + alasan). Ber-scope
// lewat x-user-id (BFF /api/kso meneruskannya dari sesi; gerbang menu KSO di BFF).
app.get("/kso/kesehatan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await kesehatanKso(await scopeOf(c)));
});
// Jalankan rekap mingguan secara manual (ops/uji). ?dry=1 = tanpa simpan & kirim.
app.post("/kso/kesehatan/rekap", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runRekapKesehatanKso({ dryRun: c.req.query("dry") === "1" }));
});
// F7 — kontrol suplai reagen per faskes × jenis alat (dari DO Accurate) + kebutuhan
// reagen vs stok. ?bulan= jendela rata-rata (1–12, default 3). Bagian order ber-scope
// lewat x-user-id (BFF /api/kso meneruskannya); bagian item = agregat perusahaan.
app.get("/kso/suplai", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await suplaiKso(await scopeOf(c), Number(c.req.query("bulan") ?? 3)));
});
// Rekap mingguan secara manual (ops/uji). ?dry=1 = tanpa kirim.
app.post("/kso/suplai/rekap", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runRekapSuplaiKso({ dryRun: c.req.query("dry") === "1" }));
});
// F6 Product Performance Scorecard — kategori → lini → brand → item. Ber-scope lewat
// x-user-id (BFF /api/product-scorecard, gerbang menu 'product-scorecard'). margin=1
// HANYA dikirim BFF untuk pembaca HPP (HoD Business/Purchasing/Direktur/admin).
app.get("/product-scorecard", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  return c.json(await productScorecard({
    from: q.from, to: q.to, level: q.level, kategori: q.kategori, lini: q.lini, brand: q.brand,
    margin: q.margin === "1", scope: await scopeOf(c),
  }));
});
app.get("/kso/produktivitas", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await ksoProduktivitas());
});

// Daftar Alat (migrasi 197) — semua alat KSO beserta status & sumbernya. Di bawah
// /kso/ supaya ikut catch-all /api/kso/* yang sudah di-gate canViewKso di BFF.
app.get("/kso/alat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await ksoDaftarAlat());
});

// Export .xlsx multi-sheet (Produktivitas per alat · Reagen keluar · Tes & revenue
// bulanan · Keterangan). Rute ini SENGAJA di bawah /kso/produktivitas/ supaya ikut
// catch-all /api/kso/* yang sudah di-gate canViewKso di BFF — tidak ada jalur akses baru.
//
// Validasi parameter sama ketatnya dengan endpoint detail: string bebas di BETWEEN
// membuat Postgres menolak dengan galat tipe yang muncul sebagai 500, bukan 400, dan
// pemanggil tidak akan tahu apa yang salah.
app.get("/kso/produktivitas/export.xlsx", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const skema = c.req.query("skema") ?? "";
  if (skema !== "PER_TEST" && skema !== "BELI_REAGEN") {
    return c.json({ error: "skema wajib PER_TEST | BELI_REAGEN" }, 400);
  }
  const dari = c.req.query("dari") ?? "";
  const sampai = c.req.query("sampai") ?? "";
  const tglOk = (t: string) => /^\d{4}-\d{2}-\d{2}$/.test(t);
  if (!tglOk(dari) || !tglOk(sampai) || dari > sampai) {
    return c.json({ error: "dari/sampai wajib YYYY-MM-DD dan dari <= sampai" }, 400);
  }
  const opts = { skema, dari, sampai };
  const buf = await buildKsoWorkbook(opts);
  return c.body(new Uint8Array(buf), 200, {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": `attachment; filename="${ksoWorkbookFilename(opts)}"`,
    "cache-control": "no-store",
  });
});

// Detail satu faskes untuk dialog "Lihat detail". Gate-nya sama dengan endpoint di
// atas (canViewKso di BFF) — rute ini melewati catch-all /api/kso/* yang sama, jadi
// tidak ada jalur akses baru yang perlu dibuka.
app.get("/kso/produktivitas/faskes/:accountId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const accountId = Number(c.req.param("accountId"));
  if (!Number.isFinite(accountId)) return c.json({ error: "accountId invalid" }, 400);
  // Skema WAJIB dan dibatasi dua nilai: satu faskes bisa memegang dua skema dengan
  // angka yang berbeda jauh, jadi detail tanpa skema akan mencampur keduanya.
  const skema = c.req.query("skema") ?? "";
  if (skema !== "PER_TEST" && skema !== "BELI_REAGEN") {
    return c.json({ error: "skema wajib PER_TEST | BELI_REAGEN" }, 400);
  }
  // Jendela bulan untuk daftar reagen. Divalidasi bentuknya, bukan cuma diteruskan:
  // string bebas di klausa BETWEEN membuat Postgres menolak dengan galat tipe yang
  // muncul sebagai 500, bukan 400 — pemanggil tidak akan tahu apa yang salah.
  const dari = c.req.query("dari") ?? "";
  const sampai = c.req.query("sampai") ?? "";
  const tglOk = (t: string) => /^\d{4}-\d{2}-\d{2}$/.test(t);
  if (!tglOk(dari) || !tglOk(sampai) || dari > sampai) {
    return c.json({ error: "dari/sampai wajib YYYY-MM-DD dan dari <= sampai" }, 400);
  }
  return c.json(await ksoFaskesDetail(accountId, skema, dari, sampai));
});

// F169 — Riwayat penempatan alat (migrasi 217). Riwayat per FASKES (dialog
// Produktivitas KSO, baca-saja) di bawah /kso/ → catch-all GET /api/kso/*
// (canViewKso). Yang dipakai menu Daftar Alat — riwayat per alat, cari faskes,
// pindah, batal — di prefix /kso-penempatan: teknisi (kunci 'kso-mutasi-alat')
// tak punya 'kso-simulator', jadi gerbangnya sendiri di BFF /api/kso-penempatan/*.
app.get("/kso/penempatan/faskes/:accountId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const accountId = Number(c.req.param("accountId"));
  if (!Number.isInteger(accountId) || accountId <= 0) return c.json({ error: "accountId invalid" }, 400);
  return c.json({ rows: await ksoRiwayatPenempatan(accountId) });
});
app.get("/kso-penempatan/alat/:assetId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const assetId = Number(c.req.param("assetId"));
  if (!Number.isInteger(assetId) || assetId <= 0) return c.json({ error: "assetId invalid" }, 400);
  return c.json({ rows: await ksoRiwayatAlat(assetId) });
});
app.get("/kso-penempatan/cari-faskes", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await ksoCariFaskes(String(c.req.query("q") ?? "").slice(0, 80)) });
});
const penempatanErr = (c: Context, e: unknown) => {
  if (e instanceof PenempatanError) return c.json({ error: e.message }, e.status);
  throw e;
};
app.post("/kso-penempatan/pindah", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try { return c.json(await ksoPindahkan(ksoBacaPindah(b), olehDari(b)), 201); } catch (e) { return penempatanErr(c, e); }
});
app.post("/kso-penempatan/batal", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await bodyJson(c);
  try { return c.json(await ksoBatalkanPindah(Number(b.asset_id))); } catch (e) { return penempatanErr(c, e); }
});

// Setelan harga keagenan (migrasi 077). Gate di halaman /pricebook/setup
// (HoD Business / Purchasing / admin) — endpoint ini memuat HPP.
app.patch("/pricebook/setup", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PricebookSetupPatch;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const res = await updatePricebookSetupRow(body);
  return res.ok ? c.json(res.row) : c.json({ error: res.error }, 400);
});

// Atur batas diskon massal per brand/kategori. Gate SAMA dgn PATCH satu baris
// (BFF canEditPricelistSetup); updatedBy diisi BFF dari sesi. GET = pratinjau.
// Query/body: brand?, kategori?, lini?, periode?, diskon (fraksi) | null = kembali ke Price Book.
const diskonMassal = (v: unknown): number | null =>
  v === null || v === undefined || v === "" || v === "null" ? null : Number(v);
app.get("/pricebook/setup/massal", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const r = await pratinjauMassalDiskon({
    periode: q.periode || undefined, brand: q.brand, kategori: q.kategori, lini: q.lini, diskon: diskonMassal(q.diskon),
  });
  return r.ok ? c.json(r.hasil) : c.json({ error: r.error }, 400);
});

app.patch("/pricebook/setup/massal", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const r = await terapkanMassalDiskon({
    periode: (b.periode as string) || undefined,
    brand: typeof b.brand === "string" ? b.brand : null,
    kategori: typeof b.kategori === "string" ? b.kategori : null,
    lini: typeof b.lini === "string" ? b.lini : null,
    diskon: diskonMassal(b.diskon),
    updatedBy: (b.updatedBy as string) ?? null,
  });
  return r.ok ? c.json(r) : c.json({ error: r.error }, 400);
});

app.post("/pricebook/setup/publish", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const rows = Array.isArray(b.rowNos) ? (b.rowNos as unknown[]).map(Number).filter(Number.isInteger) : undefined;
  return c.json(await publishPricebookSetup(rows, (b.by as string) ?? null, (b.periode as string) || undefined));
});

app.post("/pricebook/setup/unpublish", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const rows = Array.isArray(b.rowNos) ? (b.rowNos as unknown[]).map(Number).filter(Number.isInteger) : undefined;
  return c.json(await unpublishPricebookSetup(rows, (b.periode as string) || undefined));
});

// Harga keagenan TERPUBLIKASI — ini yang dibuka Account Manager. Tanpa HPP &
// margin: kolomnya tidak di-SELECT sama sekali, jadi tak ada jalan bocor.
// Export PDF daftar harga terpublikasi. POST (bukan GET) karena daftar row_no
// yang dicentang user bisa ratusan — terlalu panjang untuk query string.
app.post("/pricebook/published/pdf", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const rowNos = Array.isArray(b.rowNos)
    ? (b.rowNos as unknown[]).map(Number).filter(Number.isInteger) : undefined;
  const pdf = await pricelistPdf({
    periode: (b.periode as string) || undefined,
    rowNos,
    oleh: (b.oleh as string) ?? null,
  });
  return c.body(new Uint8Array(pdf), 200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="daftar-harga-keagenan.pdf"`,
  });
});

app.get("/pricebook/published", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const rows = await listPublishedKeagenan({
    periode: q.periode, q: q.q, lini: q.lini, limit: q.limit ? Number(q.limit) : undefined,
  });
  return c.json({ count: rows.length, rows });
});

// ── Klasifikasi produk & kode produk (migrasi 072) ──────────────────────────
// Kode KK.PP.CC.SSS.NNNN. Isi awal dari importer
// scripts/db/import_product_classification.py (data tidak di repo).
// Gate akses ada di BFF (apps/web /api/klasifikasi/*): lihat utk user berizin,
// tulis hanya HoD Business/Purchasing/admin.
app.get("/klasifikasi/taxonomy", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ rows: await klasifikasiTaxonomy() });
});

app.get("/klasifikasi/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await klasifikasiSummary());
});

app.get("/klasifikasi/codes", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const rows = await listKlasifikasiCodes({
    kategoriId: q.kategori, lineId: q.line, classId: q.class, subClassId: q.sub_class,
    sumber: q.sumber, q: q.q, limit: q.limit ? Number(q.limit) : undefined,
  });
  return c.json({ count: rows.length, rows });
});

// Pratinjau kode berikutnya — TIDAK menyimpan apa pun (bukan reservasi nomor).
app.get("/klasifikasi/next-kode", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  if (!q.kategori || !q.line || !q.class || !q.sub_class) {
    return c.json({ error: "butuh query kategori, line, class, sub_class" }, 400);
  }
  const r = await nextKlasifikasiKode(q.kategori, q.line, q.class, q.sub_class);
  return r.ok ? c.json(r.data) : c.json({ error: r.error }, 400);
});

app.post("/klasifikasi/codes", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: KlasifikasiCodeInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const r = await createKlasifikasiCode(body);
  return r.ok ? c.json({ kode: r.kode }, 201) : c.json({ error: r.error }, 400);
});

app.post("/klasifikasi/taxonomy", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: KlasifikasiNodeInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const r = await upsertKlasifikasiNode(body);
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 400);
});

app.delete("/klasifikasi/taxonomy", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const level = q.level as KlasifikasiLevel;
  if (!level || !q.kategori || !q.id) {
    return c.json({ error: "butuh query level, kategori, id (+ class untuk sub_class)" }, 400);
  }
  const r = await deleteKlasifikasiNode(level, q.kategori, q.id, q.class);
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 409);
});

app.get("/klasifikasi/review", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const rows = await listKlasifikasiReview(q.status || undefined,
    q.limit ? Number(q.limit) : undefined);
  return c.json({ count: rows.length, rows });
});

// Pilihan sub class di bawah induk baris antrean — bahan dialog "Selesaikan".
app.get("/klasifikasi/review/:id/sub-class", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const res = await klasifikasiSubClassPilihan(Number(c.req.param("id")));
  return res.ok ? c.json(res) : c.json({ error: res.error }, 400);
});

// Selesaikan baris antrean: daftarkan/pilih sub class → terbitkan kode → tandai
// beres, dalam satu transaksi. Menggantikan tombol lama yang cuma mengubah status.
app.post("/klasifikasi/review/:id/selesaikan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await c.req.json().catch(() => ({}) as Record<string, unknown>);
  const res = await selesaikanKlasifikasiReview(Number(c.req.param("id")), {
    subClassId: (b.subClassId as string) ?? null,
    subClassNama: (b.subClassNama as string) ?? null,
    akuiNamaSama: b.akuiNamaSama === true,
    by: ((b.by ?? b.createdBy) as string) ?? null,
  });
  return res.ok ? c.json(res) : c.json({ error: res.error }, 400);
});

app.post("/klasifikasi/review/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { status?: string };
  try { body = await c.req.json(); } catch { body = {}; }
  const r = await setKlasifikasiReviewStatus(Number(c.req.param("id")), body.status ?? "");
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 400);
});

// ── Pricelist — harga jual per produk (setup HoD/Purchasing → publish → AM) ──
// Role-guard ada di BFF (apps/web /api/pricelist*); di sini hanya validasi DB.
app.get("/pricelist", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status");
  const rows = await listPricelist(status === "draft" || status === "published" ? status : undefined);
  return c.json({ count: rows.length, rows });
});

app.post("/pricelist", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PricelistInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (body.product_id == null || body.product_id === "") return c.json({ error: "product_id wajib" }, 400);
  const row = await upsertPricelist(body);
  return row ? c.json(row, 201) : c.json({ error: "gagal menyimpan" }, 400);
});

app.post("/pricelist/publish", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { ids?: string[]; published_by?: string };
  try { body = await c.req.json(); } catch { body = {}; }
  return c.json(await publishPricelist(body.ids, body.published_by ?? null));
});

app.post("/pricelist/unpublish", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { ids?: string[] };
  try { body = await c.req.json(); } catch { body = {}; }
  return c.json(await unpublishPricelist(body.ids));
});

app.delete("/pricelist/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deletePricelist(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

// ── F39 Supplier ETA Tracker ──
const SUPPLIER_ETA_STATUSES: SupplierEtaStatus[] = ["pending", "arrived", "cancelled"];

app.get("/supplier-eta", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status");
  const rows = await listSupplierEta({
    status: SUPPLIER_ETA_STATUSES.includes(status as SupplierEtaStatus) ? (status as SupplierEtaStatus) : undefined,
    vendorId: c.req.query("vendor_id") || undefined,
    overdueOnly: c.req.query("overdue") === "true",
  });
  return c.json({ count: rows.length, rows });
});

app.post("/supplier-eta", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: SupplierEtaInput;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.vendor_name?.trim() || !body.item_desc?.trim() || !body.eta_date) {
    return c.json({ error: "vendor_name, item_desc, eta_date wajib" }, 400);
  }
  if (body.qty != null && Number(body.qty) < 0) {
    return c.json({ error: "qty tidak boleh negatif" }, 400);
  }
  const row = await createSupplierEta(body);
  return c.json(row, 201);
});

app.patch("/supplier-eta/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: SupplierEtaUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const wajib = validateSupplierEtaPatch(body);
  if (wajib) return c.json({ error: wajib }, 400);
  if (body.status && !SUPPLIER_ETA_STATUSES.includes(body.status)) {
    return c.json({ error: "status tidak valid" }, 400);
  }
  if (body.qty != null && Number(body.qty) < 0) {
    return c.json({ error: "qty tidak boleh negatif" }, 400);
  }
  const row = await updateSupplierEta(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/supplier-eta/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteSupplierEta(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

// ── Accurate master mirror (port legacy accurate_customer/item/branch) ──
async function accBody<T>(c: Context): Promise<T[] | null> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return null;
  }
  if (Array.isArray(body)) return body as T[];
  const b = body as { records?: unknown; data?: unknown };
  if (Array.isArray(b.records)) return b.records as T[];
  if (Array.isArray(b.data)) return b.data as T[];
  return null;
}

app.post("/accurate/customers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const recs = await accBody<{ id: number; no?: string; name?: string; branch_id?: number; raw?: unknown }>(c);
  if (!recs) return c.json({ error: "body array / {records|data:[...]} wajib" }, 400);
  return c.json({ upserted: await upsertCustomers(recs) }, 201);
});

app.post("/accurate/branches", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const recs = await accBody<{ id: number; name?: string; suspended?: boolean; raw?: unknown }>(c);
  if (!recs) return c.json({ error: "body array / {records|data:[...]} wajib" }, 400);
  return c.json({ upserted: await upsertBranches(recs) }, 201);
});

app.post("/accurate/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const recs = await accBody<{ id: number; no?: string; name?: string; category?: string; unit_price?: number; raw?: unknown }>(c);
  if (!recs) return c.json({ error: "body array / {records|data:[...]} wajib" }, 400);
  return c.json({ upserted: await upsertItems(recs) }, 201);
});

// Daftar item per halaman untuk menu Katalog & Stok (/products). Didaftarkan
// SEBELUM /accurate/:entity supaya literal "items/list" tidak ditangkap rute
// dinamis itu.
app.get("/accurate/items/list", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const { rows, total, limit, offset } = await listItemsPaged({
    q: q.q || undefined,
    sort: isItemSort(q.sort) ? q.sort : undefined,
    dir: q.dir === "desc" ? "desc" : "asc",
    limit: q.limit ? Number(q.limit) : undefined,
    offset: q.offset ? Number(q.offset) : undefined,
  });
  return c.json({ entity: "items", count: rows.length, total_rows: total, limit, offset, rows });
});

app.get("/accurate/:entity", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const entity = c.req.param("entity");
  if (entity !== "customers" && entity !== "items" && entity !== "branches" && entity !== "vendors") {
    return c.json({ error: "entity harus customers|items|branches|vendors" }, 400);
  }
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 100, 1), 10000);
  // ?q= → cari by no/nama DI DB (sumber dropdown pilih-dari-katalog F22).
  // Tanpa q, perilaku lama dipertahankan: potongan terbaru by last_synced_at.
  // ?jenis=alat → hanya item berkode alat (IDS./ADR.) — pengisi Instalasi Alat.
  const rows = await listMirror(entity, limit, c.req.query("q") || undefined, { hanyaAlat: c.req.query("jenis") === "alat" });
  return c.json({ entity, count: rows.length, rows });
});

// ── F37 Cross-Branch Stock Visibility — stok per gudang + korelasi ke total ──
// Fungsi KEDUA di menu /inventory (fungsi pertama = cek stok agregat, lihat
// GET /accurate/items di atas). Read-only: data masuk lewat importer
// scripts/db/import_stock_branch.py, bukan lewat endpoint ini.
app.get("/stock/warehouses", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listWarehouses({ aktifSaja: c.req.query("aktif") === "1" });
  return c.json({ count: rows.length, warehouses: rows });
});

app.get("/stock/branch", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const wh = c.req.query("warehouse");
  if (wh) {
    // Validasi terhadap master supaya typo tidak balik "0 baris" yang
    // menyesatkan (kelihatan seperti "gudang ini kosong").
    const known = await listWarehouses();
    if (!known.some((w) => w.kode === wh)) {
      return c.json({ error: `warehouse tak dikenal: ${wh}`, valid: known.map((w) => w.kode) }, 400);
    }
  }
  const out = await listStockBranch({
    q: c.req.query("q") ?? undefined,
    warehouse: wh ?? undefined,
    hanyaSelisih: c.req.query("selisih") === "1",
    hanyaNegatif: c.req.query("negatif") === "1",
    tanpaData: c.req.query("tanpa_data") === "1",
    sort: isStockSort(c.req.query("sort")) ? c.req.query("sort") : undefined,
    dir: c.req.query("dir") === "desc" ? "desc" : "asc",
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
    offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
  });
  return c.json({ count: out.rows.length, total_rows: out.total_rows, rows: out.rows });
});

app.get("/stock/branch/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await stockBranchSummary());
});

// ── Form PIC Divisi (migrasi 168/170/171) — SEMUA read-only ──
// Datanya masuk lewat scripts/ops/pic-form-*, bukan HTTP; tak ada POST di sini.
app.get("/picform/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await picFormSummary());
});

app.get("/picform/divisi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listDivisi();
  return c.json({ count: rows.length, divisi: rows });
});

// `kondisi`/`target` menerima 4 level resmi ATAU sentinel 'BELUM' (= NULL).
// Divalidasi supaya salah ketik tidak balik "0 baris" yang terlihat seperti
// "memang tak ada", bukan "filternya salah" — pola sama validasi `warehouse`
// di /stock/branch.
const LEVEL_SAH = ["Manual", "Digitalisasi", "Otomasi", "AI", "BELUM"];
app.get("/picform/sop-langkah", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const kondisi = c.req.query("kondisi");
  const target = c.req.query("target");
  for (const [nama, v] of [["kondisi", kondisi], ["target", target]] as const) {
    if (v && !LEVEL_SAH.includes(v)) {
      return c.json({ error: `${nama} tak dikenal: ${v}`, valid: LEVEL_SAH }, 400);
    }
  }
  const divisi = c.req.query("divisi");
  if (divisi && !(await listDivisi()).some((d) => d.key === divisi)) {
    return c.json({ error: `divisi tak dikenal: ${divisi}` }, 400);
  }
  const out = await listSopLangkah({
    q: c.req.query("q") ?? undefined,
    divisi: divisi ?? undefined,
    kondisi: kondisi ?? undefined,
    target: target ?? undefined,
    targetKosong: c.req.query("target_kosong") === "1",
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
    offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
  });
  return c.json({ count: out.rows.length, total_rows: out.total_rows, rows: out.rows });
});

app.get("/picform/raci", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const divisi = c.req.query("divisi");
  if (divisi && !(await listDivisi()).some((d) => d.key === divisi)) {
    return c.json({ error: `divisi tak dikenal: ${divisi}` }, 400);
  }
  const out = await listRaciPosisi({
    q: c.req.query("q") ?? undefined,
    divisi: divisi ?? undefined,
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
    offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
  });
  return c.json({ count: out.rows.length, total_rows: out.total_rows, rows: out.rows });
});

app.get("/picform/kelengkapan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await picFormKelengkapan();
  return c.json({ count: rows.length, rows });
});

// Graf koordinasi antar posisi (Tabel C) — isi menu Spider Network. Jalur A9
// lama (/network/graph dari message_annotation) TIDAK dihapus; lihat komentar
// koordinasiGraf() di repo/picform.ts.
app.get("/picform/koordinasi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const divisi = c.req.query("divisi");
  if (divisi && !(await listDivisi()).some((d) => d.key === divisi)) {
    return c.json({ error: `divisi tak dikenal: ${divisi}` }, 400);
  }
  return c.json(await koordinasiGraf({ divisi: divisi ?? undefined }));
});

// Pohon pekerjaan (divisi → posisi → tugas, dan divisi → SOP → langkah) —
// pengisi tab "Pohon Pekerjaan" di /network. Sengaja TANPA paginasi: lihat
// alasannya di pohonPekerjaan() (repo/picform.ts) — pohon yang dipotong memberi
// hitungan cabang yang salah tanpa bersuara.
app.get("/picform/pohon", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await pohonPekerjaan());
});

// Rantai orang → posisi → proses + karyawan yang belum tertaut beserta
// alasannya (employee_posisi_gap, ditulis posisi-employee-match.mjs).
app.get("/picform/raci-karyawan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await raciKaryawanPosisi());
});

// Satu-satunya jalur TULIS di /picform/*. Otorisasi dilakukan di lapisan WEB
// (apps/web/src/app/api/picform/tautan/route.ts → requireRaciEdit) karena di
// sanalah sesi login terbaca; apps/api hanya dijangkau lewat x-service-token
// dan menerima `oleh` yang SUDAH terverifikasi. Jangan pernah memanggil
// endpoint ini langsung dari klien.
app.post("/picform/tautan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { employee_id?: string; posisi_id?: number; oleh?: string } = {};
  try { b = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!b.employee_id || !b.posisi_id) return c.json({ error: "employee_id + posisi_id wajib" }, 400);
  if (!b.oleh) return c.json({ error: "oleh wajib (identitas pemutus, dari sesi login)" }, 400);
  const out = await setTautanManual(b.employee_id, Number(b.posisi_id), b.oleh);
  return c.json(out, out.ok ? 200 : 400);
});

app.delete("/picform/tautan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const employeeId = c.req.query("employee_id");
  const posisiId = c.req.query("posisi_id");
  if (!employeeId || !posisiId) return c.json({ error: "employee_id + posisi_id wajib" }, 400);
  const out = await hapusTautanManual(employeeId, Number(posisiId));
  return c.json(out, out.ok ? 200 : 400);
});

// ── Log operasional: delivery / email / alert (port legacy *_log) ──
app.post("/logs/delivery", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: Record<string, unknown> = {};
  try { b = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  return c.json(await recordDelivery(b as Parameters<typeof recordDelivery>[0]), 201);
});

app.post("/logs/email", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { kind?: string; subject?: string } = {};
  try { b = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!b.kind || !b.subject) return c.json({ error: "kind + subject wajib" }, 400);
  return c.json(await recordEmail(b as Parameters<typeof recordEmail>[0]), 201);
});

app.post("/logs/alert", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let b: { kind?: string; title?: string } = {};
  try { b = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!b.kind || !b.title) return c.json({ error: "kind + title wajib" }, 400);
  return c.json(await recordAlert(b as Parameters<typeof recordAlert>[0]), 201);
});

app.get("/logs/:type", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const type = c.req.param("type");
  if (type !== "delivery" && type !== "email" && type !== "alert") {
    return c.json({ error: "type harus delivery|email|alert" }, 400);
  }
  const rows = await listLogs(type);
  return c.json({ type, count: rows.length, rows });
});

// ── Export dokumen → HTML siap-print (port legacy export_pdf, tanpa lib PDF) ──
app.get("/export/sales-doc/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const html = await renderSalesDocHtml(c.req.param("id"));
  if (!html) return c.json({ error: "dokumen tidak ditemukan" }, 404);
  return c.html(html);
});

app.get("/export/briefing/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const html = await renderBriefingHtml(c.req.param("id"));
  if (!html) return c.json({ error: "briefing tidak ditemukan" }, 404);
  return c.html(html);
});

// HOD daily reminder — rekap kepatuhan plan/report (port cron_hod_daily_reminder).
app.post("/reminders/hod/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { to?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  return c.json(await runHodDaily(body.to), 201);
});

// Read model draft penagihan (status: draft|approved|sent|canceled).
app.get("/ar/collection-drafts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") || undefined;
  const drafts = await listCollectionDrafts(status);
  return c.json({ count: drafts.length, drafts });
});

// Siklus kirim A3 (aksi manusia, Layer 5): approve → send → (atau cancel).
app.post("/ar/collection-drafts/:id/approve", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { approver_id?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await approveCollectionDraft(c.req.param("id"), body.approver_id);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ar/collection-drafts/:id/send", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { to?: string; approver_id?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.to) return c.json({ error: "body.to (tujuan WA) wajib" }, 400);
  const r = await sendCollectionDraft(c.req.param("id"), body.to, body.approver_id);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ar/collection-drafts/:id/cancel", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { approver_id?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const r = await cancelCollectionDraft(c.req.param("id"), body.approver_id);
  return c.json(r, r.ok ? 200 : 400);
});

// ── CRM reminder AM (port legacy am_reminder) ──
app.post("/reminders", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_id?: string; am_name?: string; reminder_date?: string; note?: string; customer_name?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.am_id || !body.reminder_date || !body.note) {
    return c.json({ error: "am_id, reminder_date (YYYY-MM-DD), note wajib" }, 400);
  }
  // Write-guard row-level: AM murni hanya boleh bikin reminder atas namanya
  // sendiri (kalau tidak, dia bisa menitipkan reminder ke AM lain padahal
  // kalendernya sendiri saja yang terlihat).
  const scope = await resolveScope(c.req.header("x-user-id"));
  if (scope.amOnly && scope.amId && body.am_id !== scope.amId) {
    return c.json({ error: "forbidden — hanya boleh membuat reminder untuk diri sendiri" }, 403);
  }
  const id = await createReminder({
    am_id: body.am_id,
    am_name: body.am_name,
    reminder_date: body.reminder_date,
    note: body.note,
    customer_name: body.customer_name,
  });
  return c.json({ id }, 201);
});

app.patch("/reminders/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { am_name?: string; reminder_date?: string; note?: string; customer_name?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateReminder(c.req.param("id"), {
    am_name: body.am_name,
    reminder_date: body.reminder_date,
    note: body.note,
    customer_name: body.customer_name,
  });
  return c.json(r, r.updated ? 200 : 404);
});

app.delete("/reminders/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteReminder(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.get("/reminders", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const reminders = await listReminders();
  return c.json({ count: reminders.length, reminders });
});

// Fire reminder due untuk mode (h | h-minus-1). Body opsional { to }.
app.post("/reminders/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { mode?: string; to?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const mode: ReminderMode = body.mode === "h-minus-1" ? "h-minus-1" : "h";
  const r = await runReminders(mode, body.to);
  return c.json(r, r.count > 0 ? 201 : 200);
});

// Status penjadwal agen (cron in-process) — observabilitas konfigurasi.
app.get("/agents/schedule", (c) => c.json(getScheduleStatus()));

// Papan status job terjadwal (migrasi 275): status tiap job dari job_run + jadwal yang
// benar-benar terdaftar di proses ini. Web: /status-job (admin).
app.get("/jobs/status", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ sekarang: new Date().toISOString(), jobs: await statusJob(jadwalTerdaftar()) });
});

// Peta layanan di /status-job: status proses server (pm2 + launchd) + ringkasan job per kelompok.
// Hanya membaca; tanpa DB, bagian job dikosongkan tapi status proses tetap tampil.
app.get("/ops/peta-layanan", async (c) => {
  const jobs = isDbEnabled() ? await statusJob(jadwalTerdaftar()) : [];
  return c.json(await petaLayanan(jobs));
});

// ── WhatsApp raw store (D1b): feeder pesan mentah → wa_message ──
app.post("/wa/messages", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { messages?: WaMessageInput[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return c.json({ error: "body.messages (array non-kosong) wajib" }, 400);
  }
  return c.json(await ingestWaMessages(body.messages), 201);
});

// Webhook gateway WA (openclaw) → wa_message. Menerima record format tap
// openclaw (single | array | {messages:[...]} | {events:[...]}). Idempoten
// (skip duplikat by input_hash). Jika WA_WEBHOOK_SECRET di-set, header
// x-wa-secret wajib cocok.
// ── F-CASHIN Mitigasi Uang Masuk Harian (rekening koran) ─────────────────────
// Ingest lewat dua jalur: WA #KORAN (inbound.ts) dan upload di menu web (POST
// /cashin/upload). Klasifikasi + pencocokan puteran jalan otomatis tiap ingest.
app.post("/cashin/upload", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const files = Array.isArray(body.files) ? body.files : null;
  if (!files || !files.length) {
    return c.json({ error: "field 'files' wajib array berisi {file_nama, pdf_base64}" }, 400);
  }
  // Diproses berurutan, bukan paralel: pencocokan pasangan puteran membaca
  // seluruh baris tanggal itu, jadi dua ingest yang jalan bersamaan bisa
  // saling menimpa hasil pasangannya.
  const hasil = [];
  for (const f of files) {
    if (!f?.pdf_base64) {
      hasil.push({ ok: false, file_nama: f?.file_nama ?? null, error: "pdf_base64 kosong" });
      continue;
    }
    const r = await ingestKoran({
      pdf_base64: String(f.pdf_base64),
      file_nama: f.file_nama ?? null,
      sumber: "web",
    });
    hasil.push("ok" in r && r.ok === true ? r : { ok: false, file_nama: f.file_nama ?? null, error: (r as { error?: string }).error });
  }
  return c.json({ hasil });
});

app.get("/cashin/harian", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const tanggal = c.req.query("tanggal") ?? wibDate();
  return c.json({ ringkasan: await ringkasanHarian(tanggal), statement: await listStatement(tanggal) });
});

app.get("/cashin/resume", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const tanggal = c.req.query("tanggal") ?? wibDate();
  const r = await ringkasanHarian(tanggal);
  return c.json({ tanggal, teks: formatResume(r), ringkasan: r });
});

app.get("/cashin/lines", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(
    await listLine({
      tanggal: c.req.query("tanggal") ?? undefined,
      kategori: c.req.query("kategori") ?? undefined,
      bank_account_id: c.req.query("bank_account_id") ?? undefined,
      q: c.req.query("q") ?? undefined,
      sort: c.req.query("sort") ?? undefined,
      dir: c.req.query("dir") ?? undefined,
      limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
      offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
    }),
  );
});

app.patch("/cashin/lines/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await triageLine(c.req.param("id"), String(body.kategori ?? ""), body.catatan ?? null);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});

app.get("/cashin/accounts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ accounts: await listAccount() });
});

app.patch("/cashin/accounts/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const result = await updateAccount(c.req.param("id"), body);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});

// Gerbang konfirmasi Finance (migrasi 178). Resume HANYA sampai ke Direktur
// lewat keputusan 'ya' di sini atau lewat balasan WA — tidak ada jalur ketiga.
app.get("/cashin/resume/daftar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const limit = c.req.query("limit") ? Number(c.req.query("limit")) : undefined;
  return c.json({ resume: await listResume(limit) });
});

// Susun draft resume SEKARANG untuk satu tanggal, tanpa menunggu periode
// hening. Tiga pemakaian nyata: (a) tombol "susun resume" di menu web,
// (b) tanggal yang timernya hilang karena api sempat restart, (c) statement
// yang semuanya masuk lewat unggahan web (tak ada #KORAN yang menjadwalkan
// apa pun). Tanpa ini, tanggal-tanggal itu tak punya jalan menuju resume sama
// sekali kecuali menunggu file baru kebetulan datang.
// Tandai satu rekening NIHIL (tanpa transaksi) untuk satu tanggal — tombol di
// menu /uang-masuk. Jalur kedua selain hashtag WA; penulis datanya SATU
// (nyatakanNihil) supaya kedua jalur tak bisa menyimpang.
app.post("/cashin/statement/nihil", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const label = String(body.label_file ?? "").trim();
  if (!label) return c.json({ error: "field 'label_file' wajib" }, 400);
  // 'oleh' WAJIB — pernyataan nihil tak bisa diverifikasi mesin, jadi ia harus
  // bisa ditelusuri ke orangnya. Penjaga CHECK di migrasi 179 menolak yang kosong.
  const oleh = String(body.oleh ?? "").trim();
  if (!oleh) return c.json({ error: "field 'oleh' wajib (siapa yang menyatakan)" }, 400);
  const r = await nyatakanNihil(label, oleh, { tanggal: body.tanggal ?? null });
  return r.ok ? c.json(r) : c.json(r, 400);
});

app.post("/cashin/resume/draft", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const tanggal = String(body.tanggal ?? "").trim() || wibDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
    return c.json({ error: "field 'tanggal' harus YYYY-MM-DD" }, 400);
  }
  const r = await buatDraftJikaLengkap(tanggal, body.grup_jid ?? null, { paksa: true });
  return c.json({ tanggal, ...r });
});

app.post("/cashin/resume/:kode/putuskan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  const keputusan = String(body.keputusan ?? "").toLowerCase();
  if (keputusan !== "ya" && keputusan !== "tidak") {
    return c.json({ error: "field 'keputusan' wajib 'ya' atau 'tidak'" }, 400);
  }
  // 'oleh' WAJIB: kolomnya dipakai sebagai jejak siapa menyetujui angka hari itu.
  // Default anonim akan membuat jejak itu bohong tanpa terlihat bohong.
  const oleh = String(body.oleh ?? "").trim();
  if (!oleh) return c.json({ error: "field 'oleh' wajib (nama/email pemutus)" }, 400);
  const r = await putuskanResume(c.req.param("kode"), keputusan as "ya" | "tidak", oleh, {
    alasan: body.alasan ?? null,
  });
  return r.ok ? c.json(r) : c.json(r, 400);
});

// Catch-up manual pemindai balasan konfirmasi (selain auto dari webhook WA).
app.post("/cashin/konfirmasi/scan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await scanKonfirmasiResume());
});

app.get("/cashin/kelengkapan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const sampai = c.req.query("sampai") ?? wibDate();
  const dari = c.req.query("dari") ?? new Date(new Date(`${sampai}T00:00:00Z`).getTime() - 29 * 86400000).toISOString().slice(0, 10);
  return c.json({ dari, sampai, ...(await matriksKelengkapan(dari, sampai)) });
});

// Baca body webhook openclaw → array record. Mengembalikan Response bila
// ditolak (secret salah / body tak valid). Dipakai /webhooks/wa & /webhooks/wa/backlog.
async function bacaWebhookWa(c: Context): Promise<OpenclawRecord[] | Response> {
  const secret = process.env.WA_WEBHOOK_SECRET;
  if (secret && c.req.header("x-wa-secret") !== secret) {
    return c.json({ error: "unauthorized" }, 401);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  // Normalisasi ke array record openclaw.
  if (Array.isArray(body)) return body as OpenclawRecord[];
  if (body && typeof body === "object") {
    const b = body as { messages?: unknown; events?: unknown };
    if (Array.isArray(b.messages)) return b.messages as OpenclawRecord[];
    if (Array.isArray(b.events)) return b.events as OpenclawRecord[];
    return [body as OpenclawRecord]; // single record
  }
  return c.json({ error: "payload tidak dikenali" }, 400);
}

// Tumpukan offline dari tap V4 openclaw: pesan yang baru tiba setelah gateway
// reconnect (gangguan internet), lebih tua dari jendela balas openclaw. HANYA
// disimpan (processed_at terisi, kind 'offline-backlog'); sengaja TIDAK memicu
// processUnprocessed / balasan — membalas ratusan pesan basi sekaligus ke grup
// lebih merugikan daripada diam. Endpoint terpisah (bukan flag di /webhooks/wa)
// supaya bridge baru yang bicara ke API lama dapat 404 dan menahan pesannya,
// bukan diam-diam diproses & dibalas.
app.post("/webhooks/wa/backlog", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const records = await bacaWebhookWa(c);
  if (records instanceof Response) return records;
  if (records.length === 0) return c.json({ ingested: 0, skipped: 0, groups: [] });
  return c.json(await ingestOpenclawMessages(records, { backlog: true }), 201);
});

app.post("/webhooks/wa", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const records = await bacaWebhookWa(c);
  if (records instanceof Response) return records;
  if (records.length === 0) return c.json({ ingested: 0, skipped: 0, groups: [] });
  const result = await ingestOpenclawMessages(records);
  // Proses inbound (#PLAN/#REPORT → tabel + balas) bila WA_INBOUND_PROCESS=true.
  // Self-guard di processUnprocessed; balasan patuh WA_DRY_RUN (default dry-run).
  let inbound;
  if (isInboundEnabled()) {
    try {
      inbound = await processUnprocessed();
    } catch (e) {
      console.error("[webhooks/wa] inbound process gagal:", e);
    }
  }
  // Balasan konfirmasi resume ("ya R12") TIDAK ber-hashtag, jadi ia tak pernah
  // terjaring processUnprocessed. Dipindai di sini supaya Finance mendapat
  // jawaban seketika — kalau digantungkan ke cron, orang membalas lalu menunggu
  // tanpa tahu balasannya masuk atau tidak. Self-guard: no-op kalau tak ada
  // draft yang menunggu.
  let konfirmasiCashin;
  if (isInboundEnabled()) {
    try {
      konfirmasiCashin = await scanKonfirmasiResume();
    } catch (e) {
      console.error("[webhooks/wa] scan konfirmasi cashin gagal:", e);
    }
  }
  return c.json({ ...result, inbound, konfirmasi_cashin: konfirmasiCashin }, 201);
});

// Trigger manual / batch pemrosesan inbound yang belum diproses (selain auto dari
// webhook). Berguna untuk catch-up. Self-guard WA_INBOUND_PROCESS.
app.post("/wa/inbound/process", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { limit?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    /* body opsional */
  }
  const limit = Math.min(Number(body.limit ?? 50) || 50, 500);
  return c.json(await processUnprocessed(limit));
});

// A1 Distillation Cascade agent — baca wa_message (raw) → distilasi via
// services/ai (/rekap) → simpan digest_rekap + log ke audit_log (D6/D1b).
app.post("/agents/a1/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { group_jid?: string; window_hours?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // body opsional — default: semua grup, window 5 jam.
  }
  const r = await runDistillationCascade({
    groupJid: body.group_jid,
    windowHours: body.window_hours,
  });
  return c.json(r, r.distilled ? 201 : 200);
});

// ── Customers read model (diturunkan dari deal) ──
app.get("/customers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const amId = c.req.query("am_id") || undefined;
  const customers = await getCustomers(amId, await scopeOf(c));
  return c.json({ count: customers.length, customers });
});

// F62 Account & Contact 360 (Fase 1) — account = accurate_customer + ekstensi CRM + kontak.
// Ber-scope via pemilik eksplisit crm_account.owner_am_id (migrasi 064).
app.get("/accounts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAccounts(await scopeOf(c));
  return c.json({ count: rows.length, accounts: rows });
});
app.get("/accounts/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const a = await getAccount(c.req.param("id"), await scopeOf(c));
  return a ? c.json(a) : c.json({ error: "account tak ditemukan" }, 404);
});
// F18 Demo & Trial — hasil demo/trial dinilai AM; konversi per produk. Ber-scope
// (AM = miliknya, HoD = cabang timnya, admin = semua). Gerbang menu di BFF.
const dtErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) =>
  e instanceof DemoTrialError ? c.json({ error: e.message }, e.status as 400) : c.json({ error: String((e as Error).message) }, 500);
app.get("/demo-trial", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await scopeOf(c);
  const status = c.req.query("status");
  const rows = await listDemoTrial(scope, {
    jenis: c.req.query("jenis") || null, am_id: c.req.query("am_id") || null, deal_id: c.req.query("deal_id") || null,
    status: status === "terbuka" || status === "ditutup" ? status : null,
  });
  return c.json({ count: rows.length, items: rows, konversi: rekapKonversi(rows), per_jenis: rekapKonversi(rows, "jenis") });
});
app.get("/demo-trial/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await getDemoTrial(await scopeOf(c), c.req.param("id"));
  return r ? c.json(r) : c.json({ error: "tak ditemukan" }, 404);
});
app.post("/demo-trial", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const scope = await scopeOf(c);
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b) return c.json({ error: "body bukan JSON yang sah" }, 400);
    let am = typeof b.am_id === "string" && b.am_id ? b.am_id : null;
    if (scope.amOnly) am = scope.amId; // AM selalu atas namanya sendiri
    // Dari kartu deal: deal harus terlihat oleh pemanggil (scope deal = am/cabang deal).
    const dealId = typeof b.deal_id === "string" && b.deal_id ? b.deal_id : null;
    if (dealId && !(await dealTerlihat(scope, dealId))) return c.json({ error: "deal tak ditemukan" }, 404);
    const facility = String(b.facility_name ?? "");
    const f = dealId || b.account_id ? null : await resolusiFaskes(facility);
    // Ambigu → minta pengguna memilih (UI menampilkan kandidat), jangan simpan
    // tanpa tautan Accurate diam-diam. Nama kandidat persis selalu lolos 'one'.
    if (f && f.kind === "ambiguous") return c.json({ error: `"${facility}" cocok ke beberapa faskes — pilih salah satu`, kandidat: f.names }, 409);
    const r = await bukaDemoTrial({
      jenis: b.jenis === "trial" ? "trial" : "demo", facility_name: f ? f.name : facility,
      account_id: f && f.kind === "one" ? f.account_id : (b.account_id ? Number(b.account_id) : null),
      alat: String(b.alat ?? ""), brand: (b.brand as string) ?? null, tanggal: (b.tanggal as string) ?? null,
      tanggal_selesai: (b.tanggal_selesai as string) ?? null, hari: b.hari == null ? null : Number(b.hari),
      catatan: (b.catatan as string) ?? null, deal_id: dealId, am_id: am, source: dealId ? "pipeline" : "web",
    }, { created_by: typeof b.oleh === "string" ? b.oleh : null });
    return c.json(r.row, 201);
  } catch (e) { return dtErr(c, e); }
});
app.patch("/demo-trial/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await ubahDemoTrial(await scopeOf(c), c.req.param("id"), await c.req.json())); }
  catch (e) { return dtErr(c, e); }
});
app.post("/demo-trial/:id/tutup", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = (await c.req.json()) as Record<string, unknown>;
    return c.json(await tutupDemoTrial(await scopeOf(c), c.req.param("id"), String(b.hasil ?? ""), (b.alasan as string) ?? null, typeof b.oleh === "string" ? b.oleh : null));
  } catch (e) { return dtErr(c, e); }
});

app.get("/demo-trial-am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ am: await listOwnerCandidates(await scopeOf(c)) });
});

// F171 Permintaan Produk Non-Master (Komite Product Development, migrasi 244). Gerbang menu
// "/permintaan-produk" (lihat/catat/ubah) + sub-fitur "permintaan-produk-putusan" (putusan &
// ambang) DIPERIKSA DI BFF; `oleh` diisi BFF dari sesi, tak pernah dari browser.
const ppErr = (c: Context, e: unknown) => {
  if (e instanceof PermintaanError) {
    const kandidat = (e as PermintaanError & { kandidat?: string[] }).kandidat;
    return c.json(kandidat ? { error: e.message, kandidat } : { error: e.message }, e.status as 400);
  }
  console.error("[permintaan-produk]", e);
  return c.json({ error: "Gagal memproses permintaan produk." }, 500);
};
const ppOleh = (b: Record<string, unknown>) => (typeof b.oleh === "string" && b.oleh.trim() ? b.oleh.trim() : null);
const ppJson = async (c: Context) => ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
// F149 (dipersempit) DO belum difaktur (migrasi 283, issue #2052) — baca cermin Accurate.
// Gerbang menu "/do-belum-faktur" (lihat / ubah ambang) DIPERIKSA DI BFF; `oleh` dari sesi.
const doFakturErr = (c: Context, e: unknown) => {
  if (e instanceof DoFakturError) return c.json({ error: e.message }, e.status as 400);
  console.error("[do-belum-faktur]", e);
  return c.json({ error: "Gagal memuat DO belum difaktur." }, 500);
};
app.get("/do-belum-faktur", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const n = (k: string) => { const v = Number(c.req.query(k)); return Number.isFinite(v) && v >= 0 ? v : undefined; };
  try {
    return c.json(await listDoBelumFaktur({ tab: c.req.query("tab"), q: c.req.query("q"), cabang: c.req.query("cabang"),
      hanya_terlambat: c.req.query("hanya_terlambat") === "1", limit: n("limit"), offset: n("offset") }));
  } catch (e) { return doFakturErr(c, e); }
});
// F10 Penerbitan Faktur — gerbang menu "/penerbitan-faktur" DIPERIKSA DI BFF; `oleh` dari sesi.
const fakturisErr = (c: Context, e: unknown) => {
  if (e instanceof FakturisError) return c.json({ error: e.message }, e.status as 400);
  console.error("[fakturis-diam]", e);
  return c.json({ error: "gagal memproses data penerbitan faktur" }, 500);
};
// F10 bagian 3 — Register Cek keluar. Gerbang menu "/register-cek" + izin per aksi DIPERIKSA DI BFF
// (tambah = input/ajukan/serahkan/cair/batal, ubah = setujui/tolak); `oleh` dari sesi.
const cekErr = (c: Context, e: unknown) => {
  if (e instanceof CekError) return c.json({ error: e.message }, e.status as 400);
  console.error("[cek-keluar]", e);
  return c.json({ error: "gagal memproses register cek" }, 500);
};
app.get("/cek-keluar", async (c) => {
  try { return c.json(await daftarCek({ status: c.req.query("status"), hari: c.req.query("hari") })); } catch (e) { return cekErr(c, e); }
});
app.get("/cek-keluar/pengingat-pratinjau", async (c) => {
  try { return c.json(await runCekHarian({ dryRun: true })); } catch (e) { return cekErr(c, e); }
});
app.post("/cek-keluar", async (c) => {
  const b = await bodyJson(c);
  try { return c.json(await buatCek(b, String(b.oleh ?? "").trim())); } catch (e) { return cekErr(c, e); }
});
app.put("/cek-keluar/:id", async (c) => {
  const b = await bodyJson(c);
  try { return c.json(await ubahDraft(c.req.param("id"), b, String(b.oleh ?? "").trim())); } catch (e) { return cekErr(c, e); }
});
app.post("/cek-keluar/:id/aksi", async (c) => {
  const b = await bodyJson(c);
  const oleh = String(b.oleh ?? "").trim();
  if (!oleh) return c.json({ error: "pelaku tak diketahui" }, 400);
  try { return c.json(await ubahStatus(c.req.param("id"), b.aksi, { oleh, catatan: b.catatan })); } catch (e) { return cekErr(c, e); }
});

// F10 bagian 2 — Faktur Revisi (tab di menu Penerbitan Faktur, gerbang di BFF).
const revisiErr = (c: Context, e: unknown) => {
  if (e instanceof RevisiError) return c.json({ error: e.message }, e.status as 400);
  console.error("[faktur-revisi]", e);
  return c.json({ error: "gagal memproses faktur revisi" }, 500);
};
app.get("/faktur-revisi", async (c) => {
  try { return c.json(await daftarRevisi({ hari: c.req.query("hari") })); } catch (e) { return revisiErr(c, e); }
});
app.post("/faktur-revisi/:id/tutup", async (c) => {
  const b = ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  try { return c.json(await tutupManual(c.req.param("id"), b)); } catch (e) { return revisiErr(c, e); }
});
app.get("/fakturis-diam", async (c) => {
  try { return c.json(await statusFakturis()); } catch (e) { return fakturisErr(c, e); }
});
// Pratinjau alarm + rekap mingguan (dry-run: tanpa tulis DB, tanpa WA).
app.get("/fakturis-diam/pratinjau", async (c) => {
  try {
    const [cek, rekap] = await Promise.all([runCekFakturisDiam({ dryRun: true }), runRekapFakturis({ dryRun: true })]);
    return c.json({ cek, rekap });
  } catch (e) { return fakturisErr(c, e); }
});
app.put("/fakturis-diam/akun", async (c) => {
  const b = ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  try { return c.json(await simpanLabelAkun(b)); } catch (e) { return fakturisErr(c, e); }
});
// F61 Tutup Buku Countdown (migrasi 295). Gerbang menu "/do-belum-faktur" di BFF:
// lihat = ringkasan; ubah = geser tanggal & pratinjau WA. `oleh` dari sesi.
const tutupBukuErr = (c: Context, e: unknown) => {
  if (e instanceof TutupBukuError) return c.json({ error: e.message }, e.status as 400);
  console.error("[tutup-buku]", e);
  return c.json({ error: "Gagal memproses tutup buku." }, 500);
};
app.get("/tutup-buku", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await ringkasTutupBuku()); } catch (e) { return tutupBukuErr(c, e); }
});
app.patch("/tutup-buku/:bulan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  try { return c.json(await geserTutupBuku(c.req.param("bulan"), b, typeof b.oleh === "string" ? b.oleh : null)); } catch (e) { return tutupBukuErr(c, e); }
});
// Pratinjau pengingat (dry-run). ?sisa=7|3|1 memaksa teks H-n tanpa menunggu jadwal.
app.get("/tutup-buku/pratinjau", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const sisa = Number(c.req.query("sisa"));
  try {
    return c.json(await runTutupBukuCountdown({ dryRun: true, paksaSisa: [7, 3, 1].includes(sisa) ? sisa : 3 }));
  } catch (e) { return tutupBukuErr(c, e); }
});
// Pratinjau rekap WA mingguan (dry-run, tak mengirim apa pun). BFF: izin ubah.
app.get("/do-belum-faktur/rekap-pratinjau", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await runRekapDoBelumFaktur({ dryRun: true })); } catch (e) { return doFakturErr(c, e); }
});
app.patch("/do-belum-faktur/param", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  try { return c.json(await doFakturUbahAmbang(b.ambang_hari_kerja, typeof b.oleh === "string" ? b.oleh : null)); } catch (e) { return doFakturErr(c, e); }
});
// F156 Arsip Dokumen (migrasi 279) — berkas di Google Drive PRIVAT, diunduh lewat sini.
// Gerbang menu "/arsip-dokumen" (lihat/buat/ubah/hapus) + kode buku (admin) DIPERIKSA DI BFF;
// service token mem-bypass JWT di sini. `oleh` diisi BFF dari sesi.
const arsipErr = (c: Context, e: unknown) => {
  if (e instanceof ArsipError) return c.json(e.field ? { error: e.message, field: e.field } : { error: e.message }, e.status as 400);
  console.error("[arsip-dokumen]", e);
  return c.json({ error: "Gagal memproses arsip dokumen." }, 500);
};
const arsipOleh = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
app.get("/arsip-dokumen", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const n = (k: string) => { const v = Number(c.req.query(k)); return Number.isFinite(v) && v >= 0 ? v : undefined; };
  try {
    return c.json(await listArsip({ q: c.req.query("q"), buku: c.req.query("buku"), periode: c.req.query("periode"), limit: n("limit"), offset: n("offset") }));
  } catch (e) { return arsipErr(c, e); }
});
app.get("/arsip-dokumen/buku", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await arsipListBuku() }); } catch (e) { return arsipErr(c, e); }
});
app.post("/arsip-dokumen/buku", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  try { return c.json({ items: await arsipSimpanBuku(b, arsipOleh(b.oleh)) }); } catch (e) { return arsipErr(c, e); }
});
// Multipart: `file`, `buku_kode`, `tanggal_dokumen`, `judul`, metadata opsional, `oleh`. Tipe dicek dari ISI berkas.
app.post("/arsip-dokumen", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try { body = await c.req.parseBody(); } catch { return c.json({ error: "invalid multipart body" }, 400); }
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "berkas wajib dipilih", field: "file" }, 400);
  if (file.size > MAKS_DOKUMEN) return c.json({ error: "berkas maksimal 8 MB", field: "file" }, 400);
  try {
    return c.json(await unggahArsip(body, { nama: file.name, buf: new Uint8Array(await file.arrayBuffer()) }, arsipOleh(body.oleh)), 201);
  } catch (e) { return arsipErr(c, e); }
});
app.patch("/arsip-dokumen/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  try { return c.json(await ubahArsip(c.req.param("id"), b, arsipOleh(b.oleh))); } catch (e) { return arsipErr(c, e); }
});
app.delete("/arsip-dokumen/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hapusArsip(c.req.param("id"), arsipOleh(c.req.query("oleh")))); } catch (e) { return arsipErr(c, e); }
});
app.get("/arsip-dokumen/:id/berkas", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await bacaBerkasArsip(c.req.param("id"));
    const ascii = d.nama.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return c.body(new Uint8Array(d.buf), 200, {
      "content-type": d.mime,
      "content-disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.nama)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  } catch (e) { return arsipErr(c, e); }
});
// Proyek HD (migrasi 314) — tracker proyek hemodialisa + Simulator HD. Gerbang menu
// "/proyek-hd" (lihat/buat/ubah) + kunci "proyek-hd-margin" DIPERIKSA DI BFF; service
// token mem-bypass JWT di sini. `oleh` diisi BFF dari sesi. Lampiran: disk server (PROYEK_HD_UPLOAD_DIR).
const hdErr = (c: Context, e: unknown) => {
  if (e instanceof ProyekHdError) return c.json(e.field ? { error: e.message, field: e.field } : { error: e.message }, e.status as 400);
  console.error("[proyek-hd]", e);
  return c.json({ error: "Gagal memproses Proyek HD." }, 500);
};
const hdOleh = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const hdBody = async (c: Context) => ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
/** Multipart: kolom teks + `file` (boleh berulang). Berkas > 8 MB ditolak sebelum dibaca. */
async function hdMultipart(c: Context): Promise<{ body: Record<string, unknown>; files: { nama: string; buf: Uint8Array }[] }> {
  let raw: Record<string, unknown>;
  try { raw = await c.req.parseBody({ all: true }); } catch { throw new ProyekHdError(400, "invalid multipart body"); }
  const daftar = ([] as unknown[]).concat(raw.file ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  const files: { nama: string; buf: Uint8Array }[] = [];
  for (const f of daftar) {
    if (f.size > MAKS_DOKUMEN) throw new ProyekHdError(400, `${f.name}: berkas maksimal 8 MB`, "file");
    files.push({ nama: f.name, buf: new Uint8Array(await f.arrayBuffer()) });
  }
  const body: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) if (k !== "file") body[k] = Array.isArray(v) ? v[0] : v;
  return { body, files };
}
app.get("/proyek-hd", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await hdListProyek() }); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/ringkasan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hdRingkasan()); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/ref", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hdReferensi()); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/faskes", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await hdCariFaskes(c.req.query("q")) }); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/param", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await hdListParam() }); } catch (e) { return hdErr(c, e); }
});
app.patch("/proyek-hd/param", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await hdBody(c);
  try { return c.json({ items: await hdUbahParam(b.nilai, hdOleh(b.oleh)) }); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/lampiran/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await hdBacaLampiran(c.req.param("id"));
    const ascii = d.nama.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return c.body(new Uint8Array(d.buf), 200, {
      "content-type": d.mime,
      "content-disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.nama)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  } catch (e) { return hdErr(c, e); }
});
app.post("/proyek-hd", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await hdBody(c);
  try { return c.json(await hdBuatProyek(b, hdOleh(b.oleh)), 201); } catch (e) { return hdErr(c, e); }
});
// Proyek HD fase 2 (migrasi 316) — data operasional. Spesifikasi kolom dilayani dari sini
// supaya form web tak menyalin daftar kolom. Rute statis WAJIB sebelum /proyek-hd/:id.
app.get("/proyek-hd/ops-spek", (c) => c.json({ items: HD_OPS.map((o) => ({ slug: o.slug, label: o.label, tunggal: o.tunggal, proyekOpsional: o.proyekOpsional, kolom: o.kolom })) }));
app.get("/proyek-hd/ops-ringkasan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hdRingkasanOps()); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/ekspor.xlsx", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const buf = await hdEksporXlsx();
    const tgl = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
    return c.body(new Uint8Array(buf), 200, {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="Proyek_HD_${tgl}.xlsx"`,
      "cache-control": "private, no-store",
    });
  } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/ops/:slug", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await hdListOps(c.req.param("slug"), c.req.query("proyek_id") || null) }); } catch (e) { return hdErr(c, e); }
});
app.post("/proyek-hd/ops/:slug", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await hdBody(c);
  try { return c.json(await hdBuatOps(c.req.param("slug"), b, hdOleh(b.oleh)), 201); } catch (e) { return hdErr(c, e); }
});
app.patch("/proyek-hd/ops/:slug/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await hdBody(c);
  try { return c.json(await hdUbahOps(c.req.param("slug"), c.req.param("id"), b, hdOleh(b.oleh))); } catch (e) { return hdErr(c, e); }
});
app.delete("/proyek-hd/ops/:slug/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hdHapusOps(c.req.param("slug"), c.req.param("id"), hdOleh(c.req.query("oleh")))); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/:id/ops", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = c.req.param("id");
  if (!/^\d{1,12}$/.test(id)) return c.json({ error: "id tidak valid" }, 400);
  try { return c.json(await hdOpsProyek(Number(id))); } catch (e) { return hdErr(c, e); }
});
app.get("/proyek-hd/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hdDetail(c.req.param("id"))); } catch (e) { return hdErr(c, e); }
});
app.patch("/proyek-hd/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await hdBody(c);
  try { return c.json(await hdUbahProyek(c.req.param("id"), b, hdOleh(b.oleh))); } catch (e) { return hdErr(c, e); }
});
app.post("/proyek-hd/:id/catatan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const { body, files } = await hdMultipart(c);
    return c.json(await hdTambahCatatan(c.req.param("id"), body, files, hdOleh(body.oleh)), 201);
  } catch (e) { return hdErr(c, e); }
});
app.post("/proyek-hd/:id/maju", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const { body, files } = await hdMultipart(c);
    return c.json(await hdMajuTahap(c.req.param("id"), body, files, hdOleh(body.oleh)));
  } catch (e) { return hdErr(c, e); }
});
// ?jenis=proyeksi_rs,margin_wrg — BFF hanya meminta margin_wrg bila peminta memegang kunci margin.
app.get("/proyek-hd/:id/simulasi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const jenis = (c.req.query("jenis") ?? "proyeksi_rs").split(",").filter((j): j is HdJenisSimulasi => (HD_JENIS_SIMULASI as readonly string[]).includes(j));
  try { return c.json({ items: await hdListSimulasi(c.req.param("id"), jenis) }); } catch (e) { return hdErr(c, e); }
});
app.post("/proyek-hd/:id/simulasi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await hdBody(c);
  try { return c.json(await hdSimpanSimulasi(c.req.param("id"), b, hdOleh(b.oleh)), 201); } catch (e) { return hdErr(c, e); }
});
app.get("/permintaan-produk", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const n = (k: string) => { const v = Number(c.req.query(k)); return Number.isFinite(v) && v >= 0 ? v : undefined; };
  try {
    return c.json(await listPermintaan({ q: c.req.query("q"), cek: c.req.query("cek"), kelompok_id: n("kelompok_id") ?? null,
      dari: c.req.query("dari"), sampai: c.req.query("sampai"), limit: n("limit"), offset: n("offset") }));
  } catch (e) { return ppErr(c, e); }
});
app.get("/permintaan-produk/analisa", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await ppAnalisa()); } catch (e) { return ppErr(c, e); }
});
app.get("/permintaan-produk/review", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await ppListReview(c.req.query("kuartal"))); } catch (e) { return ppErr(c, e); }
});
app.get("/permintaan-produk/opsi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ ...(await ppOpsi()), param: await ppBacaParam() }); } catch (e) { return ppErr(c, e); }
});
app.get("/permintaan-produk/sku", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await ppCariSku(c.req.query("q") ?? "")); } catch (e) { return ppErr(c, e); }
});
app.post("/permintaan-produk", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await ppJson(c);
  const oleh = ppOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await catatPermintaan(b, oleh), 201); } catch (e) { return ppErr(c, e); }
});
app.patch("/permintaan-produk/:id{[0-9]+}", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await ppJson(c);
  const oleh = ppOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await ubahPermintaan(Number(c.req.param("id")), b, oleh)); } catch (e) { return ppErr(c, e); }
});
app.post("/permintaan-produk/kelompok", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await ppJson(c);
  const oleh = ppOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await ppSimpanKelompok(b, oleh)); } catch (e) { return ppErr(c, e); }
});
app.post("/permintaan-produk/review", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await ppJson(c);
  const oleh = ppOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await ppUsulkan(b, oleh)); } catch (e) { return ppErr(c, e); }
});
app.post("/permintaan-produk/review/:id{[0-9]+}/putusan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await ppJson(c);
  const oleh = ppOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await ppPutuskan(Number(c.req.param("id")), b, oleh)); } catch (e) { return ppErr(c, e); }
});
app.patch("/permintaan-produk/param", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await ppJson(c);
  const oleh = ppOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await ppUbahParam(b, oleh)); } catch (e) { return ppErr(c, e); }
});

// F173 Pameran — Registrasi Pengunjung & Kupon Undian (migrasi 259). Dua jalur:
// • /pameran-publik/:slug — form publik di HP pengunjung (BFF /api/publik/pameran tanpa sesi,
//   hanya meneruskan dua endpoint ini). Dibatasi per IP di sini; IP diteruskan BFF.
// • /pameran/* — menu Pameran; gerbang menu & aksi DIPERIKSA DI BFF, `oleh` dari sesi.
const pmErr = (c: Context, e: unknown) => {
  if (e instanceof PameranError) return c.json({ error: e.message }, e.status as 400);
  if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400);
  console.error("[pameran]", e);
  return c.json({ error: "Gagal memproses data pameran." }, 500);
};
const pmJson = async (c: Context) => ((await c.req.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
const pmSlug = (c: Context) => { const s = c.req.param("slug") ?? ""; return /^[a-z0-9][a-z0-9-]{2,59}$/.test(s) ? s : null; };
// Jatah kirim per IP PER ACARA (kolom pameran.jatah_ip, migrasi 261) — menahan skrip pengisi
// massal, BUKAN antrean booth. Wi-Fi venue & CGNAT operator = ratusan pengunjung satu IP:
// uji beban 30 Okt 2026, 500 pengunjung satu IP dengan jatah tetap 40 → 460 ditolak. Momen
// panggung (±1.800 penonton) diberi jatah besar dari form Pameran tanpa rilis.
const pmJatah = new Map<string, number[]>();
function pmBolehKirim(kunci: string, jatah: number): boolean {
  const kini = Date.now();
  const jejak = (pmJatah.get(kunci) ?? []).filter((t) => kini - t < 10 * 60_000);
  if (jejak.length >= jatah) { pmJatah.set(kunci, jejak); return false; }
  jejak.push(kini);
  pmJatah.set(kunci, jejak);
  if (pmJatah.size > 5000) for (const [k, v] of pmJatah) if (!v.some((t) => kini - t < 10 * 60_000)) pmJatah.delete(k);
  return true;
}
app.get("/pameran-kab-kota", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmListKabKota()); } catch (e) { return pmErr(c, e); }
});
app.get("/pameran-publik/:slug", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const slug = pmSlug(c);
  if (!slug) return c.json({ error: "Pameran tidak ditemukan." }, 404);
  try { return c.json(await pmInfoPublik(slug)); } catch (e) { return pmErr(c, e); }
});
app.post("/pameran-publik/:slug/daftar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const slug = pmSlug(c);
  if (!slug) return c.json({ error: "Pameran tidak ditemukan." }, 404);
  const ip = c.req.header("x-pengunjung-ip")?.slice(0, 64) || null;
  try {
    return c.json(await pmDaftarPublik(slug, await pmJson(c), { ip, ua: c.req.header("x-pengunjung-ua") ?? null }, pmBolehKirim), 201);
  } catch (e) { return pmErr(c, e); }
});
const pmOleh = (b: Record<string, unknown>) => (typeof b.oleh === "string" && b.oleh.trim() ? b.oleh.trim() : null);
const pmNum = (c: Context, k: string) => { const v = Number(c.req.query(k)); return Number.isFinite(v) && v >= 0 ? v : undefined; };
app.get("/pameran", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmListAcara()); } catch (e) { return pmErr(c, e); }
});
app.post("/pameran", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await pmJson(c);
  const oleh = pmOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await pmBuatAcara(b, oleh), 201); } catch (e) { return pmErr(c, e); }
});
app.patch("/pameran/:id{[0-9]+}", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmUbahAcara(Number(c.req.param("id")), await pmJson(c))); } catch (e) { return pmErr(c, e); }
});
app.get("/pameran/:id{[0-9]+}/pengunjung", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await pmListPengunjung(Number(c.req.param("id")), {
      q: c.req.query("q"), limit: pmNum(c, "limit"), offset: pmNum(c, "offset"), semua: c.req.query("semua") === "1",
    }));
  } catch (e) { return pmErr(c, e); }
});
app.delete("/pameran/pengunjung/:id{[0-9]+}", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmHapusPengunjung(Number(c.req.param("id")))); } catch (e) { return pmErr(c, e); }
});
app.post("/pameran/pengunjung/:id{[0-9]+}/deal", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmJadikanDeal(Number(c.req.param("id")), await scopeOf(c), await pmJson(c)), 201); } catch (e) { return pmErr(c, e); }
});
app.get("/pameran/:id{[0-9]+}/layar", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmRingkasLayar(Number(c.req.param("id")))); } catch (e) { return pmErr(c, e); }
});
app.get("/pameran/:id{[0-9]+}/undian", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmListUndian(Number(c.req.param("id")))); } catch (e) { return pmErr(c, e); }
});
app.post("/pameran/:id{[0-9]+}/undian", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const b = await pmJson(c);
  const oleh = pmOleh(b);
  if (!oleh) return c.json({ error: "oleh wajib (diisi BFF dari sesi)" }, 400);
  try { return c.json(await pmKocok(Number(c.req.param("id")), b, oleh), 201); } catch (e) { return pmErr(c, e); }
});
app.patch("/pameran/undian/:id{[0-9]+}", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await pmUbahStatusUndian(Number(c.req.param("id")), await pmJson(c))); } catch (e) { return pmErr(c, e); }
});

// F70 PIP 90-Day Tracker + Improvement (migrasi 236, repo/pip.ts). Menu/izin = fitur 'karyawan'
// (dijaga BFF requireFeature "/karyawan"); scope data = resolveScope seperti /raport/*. Pelaku `oleh`
// dari sesi (BFF), bukan dari pengguna.
const pipErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof PipError) return c.json({ error: e.message, field: e.field }, e.status);
  // 42P01 = tabel belum ada (migrasi 236 belum diterapkan) → 503, bukan 500 buram.
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  return c.json({ error: "gagal memproses PIP" }, 500);
};
const pipId = (v: string): number | null => (/^\d{1,15}$/.test(v) ? Number(v) : null);
const pipBody = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new PipError(400, "body bukan JSON object yang sah");
  return b as Record<string, unknown>;
};
const pipOleh = (b: Record<string, unknown>): string | null => (typeof b.oleh === "string" && b.oleh.trim() ? b.oleh.trim().slice(0, 100) : null);
app.get("/improvement", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await getImprovement(await scopeOf(c), c.req.query("periods") ?? null)); }
  catch (e) { return pipErr(c, e); }
});
app.get("/improvement/:amId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await getEmployeeJourney(await scopeOf(c), c.req.param("amId"), c.req.query("periods") ?? null)); }
  catch (e) { return pipErr(c, e); }
});
app.get("/pip/cases", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await listPipCases(await scopeOf(c), c.req.query("status") ?? null)); }
  catch (e) { return pipErr(c, e); }
});
app.post("/pip/cases", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await pipBody(c);
    return c.json(await startPipCase(await scopeOf(c), b, pipOleh(b)), 201);
  } catch (e) { return pipErr(c, e); }
});
app.get("/pip/cases/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = pipId(c.req.param("id"));
    if (id == null) return c.json({ error: "id tidak valid" }, 400);
    const r = await getPipCase(await scopeOf(c), id);
    return r ? c.json(r) : c.json({ error: "PIP tidak ditemukan" }, 404);
  } catch (e) { return pipErr(c, e); }
});
app.post("/pip/cases/:id/goals", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = pipId(c.req.param("id"));
    if (id == null) return c.json({ error: "id tidak valid" }, 400);
    const b = await pipBody(c);
    return c.json(await addPipGoal(await scopeOf(c), id, b, pipOleh(b)), 201);
  } catch (e) { return pipErr(c, e); }
});
app.post("/pip/cases/:id/milestones", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = pipId(c.req.param("id"));
    if (id == null) return c.json({ error: "id tidak valid" }, 400);
    const b = await pipBody(c);
    return c.json(await addPipMilestone(await scopeOf(c), id, b, pipOleh(b)), 201);
  } catch (e) { return pipErr(c, e); }
});
app.post("/pip/cases/:id/checkins", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = pipId(c.req.param("id"));
    if (id == null) return c.json({ error: "id tidak valid" }, 400);
    const b = await pipBody(c);
    return c.json(await addPipCheckin(await scopeOf(c), id, b, pipOleh(b)), 201);
  } catch (e) { return pipErr(c, e); }
});
app.post("/pip/cases/:id/outcome", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = pipId(c.req.param("id"));
    if (id == null) return c.json({ error: "id tidak valid" }, 400);
    const b = await pipBody(c);
    return c.json(await setPipOutcome(await scopeOf(c), id, b, pipOleh(b)));
  } catch (e) { return pipErr(c, e); }
});
app.patch("/pip/milestones/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = pipId(c.req.param("id"));
    if (id == null) return c.json({ error: "id tidak valid" }, 400);
    const b = await pipBody(c);
    return c.json(await decidePipMilestone(await scopeOf(c), id, b, pipOleh(b)));
  } catch (e) { return pipErr(c, e); }
});

// F56 Onboarding Checklist Karyawan Baru (migrasi 213, repo/onboarding.ts). Gerbang menu/izin
// (requireFeature "/onboarding") di BFF; audiens (admin/superuser/Direktur = semua, HoD = cabang
// timnya, lainnya 403) ditegakkan di repo. Pelaku `oleh` dari sesi (BFF), bukan dari pengguna.
const onboardingErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof OnboardingError) return c.json({ error: e.message, field: e.field }, e.status);
  // 42P01 = tabel belum ada (migrasi 213 belum diterapkan) → 503, bukan 500 buram.
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  return c.json({ error: "gagal memproses onboarding" }, 500);
};
const onboardingId = (v: string): number | null => (/^\d{1,15}$/.test(v) ? Number(v) : null);
const onboardingBody = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new OnboardingError(400, "body bukan JSON object yang sah");
  return b as Record<string, unknown>;
};
app.get("/onboarding", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await listOnboardingCases(await scopeOf(c), c.req.query("status") ?? null) }); }
  catch (e) { return onboardingErr(c, e); }
});
app.get("/onboarding/candidates", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await listOnboardingCandidates(await scopeOf(c)) }); }
  catch (e) { return onboardingErr(c, e); }
});
app.get("/onboarding/templates", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await listOnboardingTemplates(await scopeOf(c))); }
  catch (e) { return onboardingErr(c, e); }
});
app.post("/onboarding/templates", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await createOnboardingTemplate(await scopeOf(c), await onboardingBody(c)), 201); }
  catch (e) { return onboardingErr(c, e); }
});
app.patch("/onboarding/templates/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = onboardingId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    return c.json(await updateOnboardingTemplate(await scopeOf(c), id, await onboardingBody(c)));
  } catch (e) { return onboardingErr(c, e); }
});
app.patch("/onboarding/items/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = onboardingId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    const b = await onboardingBody(c);
    return c.json(await updateOnboardingItem(await scopeOf(c), id, b, typeof b.oleh === "string" ? b.oleh : null));
  } catch (e) { return onboardingErr(c, e); }
});
app.post("/onboarding", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const b = await onboardingBody(c);
    return c.json(await startOnboarding(await scopeOf(c), b, typeof b.oleh === "string" ? b.oleh : null), 201);
  } catch (e) { return onboardingErr(c, e); }
});
app.get("/onboarding/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = onboardingId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    const r = await getOnboardingCase(await scopeOf(c), id);
    return r ? c.json(r) : c.json({ error: "onboarding tidak ditemukan" }, 404);
  } catch (e) { return onboardingErr(c, e); }
});
app.post("/onboarding/:id/cancel", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = onboardingId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    return c.json(await cancelOnboarding(await scopeOf(c), id));
  } catch (e) { return onboardingErr(c, e); }
});

// F65 Leads — lead terpisah dari deal; lolos BANT ≥3 → konversi jadi deal.
// Ber-scope (AM = miliknya, HoD = cabang timnya, admin = semua) lewat x-user-id.
// Gerbang menu/izin (requireFeature "/leads") ada di BFF.
const leadErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) =>
  e instanceof LeadError ? c.json({ error: e.message }, e.status as 400) : c.json({ error: String((e as Error).message) }, 500);
app.get("/leads", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listLeads(await scopeOf(c), {
    status: c.req.query("status") || null, am_id: c.req.query("am_id") || null,
    source: c.req.query("source") || null, basi: c.req.query("basi") === "1", q: c.req.query("q") || null,
  });
  return c.json({ count: rows.length, leads: rows });
});
app.get("/leads/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await scopeOf(c);
  const l = await getLead(scope, c.req.param("id"));
  if (!l) return c.json({ error: "lead tak ditemukan" }, 404);
  return c.json({ ...l, duplikat: await cariDuplikat(l.facility_name, Number(l.id)) });
});
app.post("/leads", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const body = (await c.req.json()) as Record<string, unknown>;
    return c.json(await buatLeadWeb(await scopeOf(c), body, typeof body.oleh === "string" ? body.oleh : null), 201);
  } catch (e) { return leadErr(c, e); }
});
app.patch("/leads/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await updateLead(await scopeOf(c), c.req.param("id"), await c.req.json())); }
  catch (e) { return leadErr(c, e); }
});
app.post("/leads/:id/konversi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    return c.json(await konversiLead(await scopeOf(c), c.req.param("id"), typeof body.oleh === "string" ? body.oleh : null));
  } catch (e) { return leadErr(c, e); }
});
app.get("/leads-am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ am: await listOwnerCandidates(await scopeOf(c)) });
});

// F130 Brosur & video produk. Brosur DIUNGGAH (multipart) → disimpan di
// Google Drive (gdrive.ts, service account); video = tautan. Gerbang menu
// (requireFeature "/brosur") di BFF; `oleh` dari sesi. Tanpa scope baris:
// materi produk sama untuk semua yang punya menu.
const materiErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) =>
  e instanceof MateriError || e instanceof DriveError
    ? c.json({ error: e.message }, e.status as 400)
    : c.json({ error: String((e as Error).message) }, 500);
// multipart (dgn/ tanpa berkas) atau JSON → isian + berkas opsional
async function bacaMateri(c: { req: { header: (k: string) => string | undefined; parseBody: () => Promise<Record<string, unknown>>; json: () => Promise<unknown> } }) {
  const ct = c.req.header("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const raw = await c.req.parseBody();
    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === "string") body[k] = v;
    const f = raw.file;
    const berkas: BerkasMasuk | null = f instanceof File && f.size > 0
      ? { isi: Buffer.from(await f.arrayBuffer()), nama: f.name, mime: f.type }
      : null;
    return { body, berkas };
  }
  return { body: (await c.req.json()) as Record<string, unknown>, berkas: null };
}
app.get("/materi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ materi: await listMateri({ termasukNonaktif: c.req.query("semua") === "1" }), drive_siap: driveSiap() });
});
app.post("/materi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const { body, berkas } = await bacaMateri(c);
    return c.json(await buatMateri(body, berkas, typeof body.oleh === "string" ? body.oleh : null), 201);
  } catch (e) { return materiErr(c, e); }
});
app.patch("/materi/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const { body, berkas } = await bacaMateri(c);
    return c.json(await ubahMateri(c.req.param("id"), body, berkas, typeof body.oleh === "string" ? body.oleh : null));
  } catch (e) { return materiErr(c, e); }
});

// F151 CN (Kredit Note) Lifecycle (migrasi 230, repo/cn.ts). Gerbang menu/izin (requireFeature "/cn") dan hak
// per tahap (HoD Sales/HoD Business/Finance/GA, apps/web/src/lib/cn-access.ts) di BFF. `oleh` dari sesi (BFF).
const cnErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof CnError) return c.json({ error: e.message, field: e.field }, e.status);
  // 42P01 = tabel belum ada (migrasi 230 belum diterapkan) → 503, bukan 500 buram.
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  return c.json({ error: "gagal memproses CN" }, 500);
};
const cnId = (v: string): number | null => (/^\d{1,15}$/.test(v) ? Number(v) : null);
const cnBody = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new CnError(400, "body bukan JSON object yang sah");
  return b as Record<string, unknown>;
};
const cnOleh = (b: Record<string, unknown>): string | null => (typeof b.oleh === "string" && b.oleh.trim() ? b.oleh.trim() : null);
app.get("/cn/peran", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await peranCn()); }
  catch (e) { return cnErr(c, e); }
});
app.get("/cn/customers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ items: await cariCustomerCn(c.req.query("q") ?? null) }); }
  catch (e) { return cnErr(c, e); }
});
app.get("/cn/kontrak", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await listKontrakCn({ status: c.req.query("status"), q: c.req.query("q"), customer_id: cnId(c.req.query("customer_id") ?? "") })); }
  catch (e) { return cnErr(c, e); }
});
app.post("/cn/kontrak", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { const b = await cnBody(c); return c.json(await buatKontrakCn(b, cnOleh(b)), 201); }
  catch (e) { return cnErr(c, e); }
});
app.post("/cn/kontrak/:id/status", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = cnId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    const b = await cnBody(c);
    return c.json(await ubahStatusKontrakCn(id, b.ke, cnOleh(b)));
  } catch (e) { return cnErr(c, e); }
});
app.get("/cn/kontrak/:id/faktur", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = cnId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    return c.json(await listFakturKandidat(id));
  } catch (e) { return cnErr(c, e); }
});
app.get("/cn/laporan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await laporanCn({ dari: c.req.query("dari"), sampai: c.req.query("sampai") })); }
  catch (e) { return cnErr(c, e); }
});
app.get("/cn/pengajuan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await listPengajuanCn({ status: c.req.query("status"), q: c.req.query("q"), customer_id: cnId(c.req.query("customer_id") ?? "") })); }
  catch (e) { return cnErr(c, e); }
});
app.post("/cn/pengajuan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { const b = await cnBody(c); return c.json(await buatPengajuanCn(b, cnOleh(b)), 201); }
  catch (e) { return cnErr(c, e); }
});
app.get("/cn/pengajuan/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = cnId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    const r = await getPengajuanCn(id);
    return r ? c.json(r) : c.json({ error: "pengajuan CN tidak ditemukan" }, 404);
  } catch (e) { return cnErr(c, e); }
});
app.post("/cn/pengajuan/:id/status", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const id = cnId(c.req.param("id"));
    if (id === null) return c.json({ error: "id tidak valid" }, 400);
    const b = await cnBody(c);
    return c.json(await pindahStatusCn(id, b, cnOleh(b)));
  } catch (e) { return cnErr(c, e); }
});

// F152 3-Way Match Faktur Pembelian (AP) — read-only, migrasi 240 (repo/ap-three-way.ts). Gerbang menu/izin
// (requireFeature "/ap-three-way") di BFF. Hasil match dihitung saat dibaca, tak disimpan.
const apErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof ApError) return c.json({ error: e.message, field: e.field }, e.status);
  // 42P01 = tabel belum ada (migrasi 240 belum diterapkan) → 503, bukan 500 buram.
  if ((e as { code?: string })?.code === "42P01") return c.json({ error: "migration_pending" }, 503);
  return c.json({ error: "gagal memproses 3-way match" }, 500);
};
app.get("/ap/three-way", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const vendor = c.req.query("vendor_id");
    if (vendor && !/^\d{1,15}$/.test(vendor)) return c.json({ error: "vendor_id tidak valid", field: "vendor_id" }, 400);
    const num = (k: string): number | null => {
      const v = c.req.query(k);
      return v && /^\d{1,9}$/.test(v) ? Number(v) : null;
    };
    for (const k of ["limit", "offset"]) {
      const v = c.req.query(k);
      if (v && !/^\d{1,9}$/.test(v)) return c.json({ error: `${k} tidak valid`, field: k }, 400);
    }
    return c.json(await listFakturAp({
      status: c.req.query("status"), q: c.req.query("q"), vendor_id: vendor ? Number(vendor) : null,
      dari: c.req.query("dari"), sampai: c.req.query("sampai"), limit: num("limit"), offset: num("offset"),
    }));
  } catch (e) { return apErr(c, e); }
});
app.get("/ap/three-way/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const raw = c.req.param("id");
    if (!/^\d{1,15}$/.test(raw)) return c.json({ error: "id tidak valid" }, 400);
    const r = await getFakturAp(Number(raw));
    return r ? c.json(r) : c.json({ error: "faktur pembelian tidak ditemukan" }, 404);
  } catch (e) { return apErr(c, e); }
});

// F74 Campaign Tracker (menyerap F46) — kampanye non-KSO per brand/item +
// periode; realisasi faktur/SO dihitung otomatis. Ber-scope lewat x-user-id;
// gerbang menu/izin (requireFeature "/kampanye") di BFF, `oleh` dari sesi.
const campaignErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) =>
  e instanceof CampaignError ? c.json({ error: e.message }, e.status as 400) : c.json({ error: String((e as Error).message) }, 500);
app.get("/campaigns", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json({ campaigns: await listKampanye(await scopeOf(c)) }); }
  catch (e) { return campaignErr(c, e); }
});
app.get("/campaigns/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await detailKampanye(await scopeOf(c), c.req.param("id"))); }
  catch (e) { return campaignErr(c, e); }
});
app.post("/campaigns", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const body = (await c.req.json()) as Record<string, unknown>;
    return c.json(await buatKampanye(await scopeOf(c), body, typeof body.oleh === "string" ? body.oleh : null), 201);
  } catch (e) { return campaignErr(c, e); }
});
app.patch("/campaigns/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const body = (await c.req.json()) as Record<string, unknown>;
    return c.json(await ubahKampanye(await scopeOf(c), c.req.param("id"), body, typeof body.oleh === "string" ? body.oleh : null));
  } catch (e) { return campaignErr(c, e); }
});
app.get("/campaign-options", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const [brands, am] = await Promise.all([opsiBrand(), listOwnerCandidates(await scopeOf(c))]);
  return c.json({ brands, am });
});
app.get("/campaign-items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ items: await cariItem(c.req.query("q") ?? "") });
});

// F95 — timeline per account (interaksi #CALL/#NOTE + aktivitas AM + tahap deal +
// faktur). Gerbang akses = getAccount dengan scope pemanggil: akun milik AM lain
// balas 404 persis seperti halaman detailnya, timelineAkun sendiri tak menyaring.
// F131 — briefing pra-kunjungan (fakta saja). Akses: lihat cekAkses di
// customer-intel.ts (AM = miliknya + tanpa pemilik; HoD = timnya + tanpa pemilik).
app.get("/accounts/:id/briefing", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await briefingFaskes(await scopeOf(c), [Number(c.req.param("id"))])); }
  catch (e) { return intelErr(c, e); }
});
// F131 — AR & kecepatan pembayaran per faskes (ringkasan chip "AR & pembayaran"
// di timeline). Gerbang akses sama dgn timeline: getAccount dgn scope pemanggil.
app.get("/accounts/:id/pembayaran", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const a = await getAccount(c.req.param("id"), await scopeOf(c));
  if (!a) return c.json({ error: "account tak ditemukan" }, 404);
  return c.json(await ringkasPembayaran([Number(a.id)]));
});
app.get("/accounts/:id/timeline", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const a = await getAccount(c.req.param("id"), await scopeOf(c));
  if (!a) return c.json({ error: "account tak ditemukan" }, 404);
  const limit = Number(c.req.query("limit") ?? 50);
  return c.json(await timelineAkun(Number(a.id), {
    limit: Number.isFinite(limit) ? limit : 50,
    kursor: c.req.query("kursor") ?? null,
  }));
});
app.patch("/accounts/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await upsertAccountFields(c.req.param("id"), await c.req.json(), await scopeOf(c))); }
  catch (e) { return c.json({ error: String((e as Error).message) }, 400); }
});
app.post("/accounts/:id/contacts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await createContact(c.req.param("id"), await c.req.json(), await scopeOf(c)), 201); }
  catch (e) { return c.json({ error: String((e as Error).message) }, 400); }
});
app.patch("/accounts/:id/contacts/:cid", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await updateContact(c.req.param("cid"), await c.req.json(), await scopeOf(c))); }
  catch (e) { return c.json({ error: String((e as Error).message) }, 400); }
});
app.delete("/accounts/:id/contacts/:cid", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await deleteContact(c.req.param("cid"), await scopeOf(c))); }
  catch (e) { return c.json({ error: String((e as Error).message) }, 400); }
});

// Daftar AM utk pemilihan pemilik akun (dropdown "Pemilik"). HoD hanya melihat
// AM di cabang timnya — sekalian jadi batas pilihan yang ditegakkan di write-guard.
app.get("/accounts-owners", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ owners: await listOwnerCandidates(await scopeOf(c)) });
});

// ── F45 Pickup Pre-Visit Verification — jadwal trip Kirim-Tagih ──────────────
// Tanggal ISO yang benar-benar ada. Regex saja tidak cukup: "2026-13-45" lolos
// pola \d{4}-\d{2}-\d{2} tapi mati di cast ::date → 500. Cek round-trip.
const isIsoDate = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
app.get("/pickup-plan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // from/to di-cast ::date di SQL → validasi bentuknya dulu, kalau tidak
  // "?from=xx" jadi 500 (22P02) alih-alih 400.
  const from = c.req.query("from");
  const to = c.req.query("to");
  for (const [k, v] of [["from", from], ["to", to]] as const) {
    if (v && !isIsoDate(v)) return c.json({ error: `${k} harus YYYY-MM-DD` }, 400);
  }
  const status = c.req.query("status");
  if (status && !["rencana", "selesai", "batal"].includes(status)) {
    return c.json({ error: "status harus rencana|selesai|batal" }, 400);
  }
  const rows = await listPickupPlans({
    status: status ?? undefined,
    from: from ?? undefined,
    to: to ?? undefined,
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
  });
  return c.json({ count: rows.length, plans: rows });
});

// Opsi form: roster kurir internal + SJ (DO Accurate) yang belum #TERIMA/#BAST.
app.get("/pickup-plan/options", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const [kurir, sj] = await Promise.all([listKurirOptions(), listSjOptions()]);
  return c.json({ kurir, sj, sj_window_days: SJ_WINDOW_DAYS });
});

app.post("/pickup-plan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const tanggal = typeof body.tanggal === "string" ? body.tanggal.trim() : "";
  const customer = typeof body.customer_name === "string" ? body.customer_name.trim() : "";
  const cabang = typeof body.cabang === "string" ? body.cabang.trim() : "";
  const kurirWa = typeof body.kurir_wa_number === "string" ? body.kurir_wa_number.trim() : "";
  if (!isIsoDate(tanggal)) return c.json({ error: "tanggal wajib & harus tanggal valid (YYYY-MM-DD)" }, 400);
  if (!customer) return c.json({ error: "customer_name wajib" }, 400);
  if (!cabang) return c.json({ error: "cabang wajib diisi" }, 400);
  // Kurir = karyawan internal: dipilih dari roster (nilai = nomor WA roster).
  // Nama & nomor diambil dari master_user, bukan dari body — nomor itulah
  // tujuan cek H-1, jadi tak boleh berupa isian bebas.
  if (!kurirWa) return c.json({ error: "kurir wajib dipilih" }, 400);
  const kurir = await resolveKurir(kurirWa);
  if (!kurir) return c.json({ error: "kurir tidak ada di roster Kirim Tagih aktif" }, 400);
  const tujuan = body.tujuan == null ? "kirim" : String(body.tujuan);
  if (!["kirim", "tagih", "kirim+tagih"].includes(tujuan)) {
    return c.json({ error: "tujuan harus kirim|tagih|kirim+tagih" }, 400);
  }
  let sjNumber: string | null = null;
  if (typeof body.sj_number === "string" && body.sj_number.trim()) {
    const sj = await cekSj(body.sj_number);
    if (!sj.ok) return c.json({ error: sj.error }, 400);
    sjNumber = sj.number;
  }
  // TIDAK dibungkus try/catch lokal (dulu ada, sengaja dilepas): itu menangkap
  // PostgresError SEBELUM sampai ke app.onError global, jadi error mentah
  // (nama constraint FK, "invalid input syntax for type bigint") bocor apa
  // adanya ke response — dikonfirmasi via curl 09-04. Endpoint lain (mis.
  // shipment-tracking) tak membungkus create-nya dan otomatis dapat format
  // rapi dari onError (23503 → "Referensi tidak valid: ...", 22P02 → "Format
  // data tidak valid: ...") — biarkan error di sini lolos ke situ juga.
  const row = await createPickupPlan({
    tanggal,
    customer_name: customer,
    account_id: body.account_id == null ? null : Number(body.account_id),
    cabang,
    tujuan: tujuan as "kirim" | "tagih" | "kirim+tagih",
    sj_number: sjNumber,
    kurir_name: kurir.nama,
    kurir_wa_number: kurir.wa_number,
    catatan: body.catatan == null ? null : String(body.catatan),
    created_by: body.created_by == null ? null : String(body.created_by),
  });
  return c.json(row, 201);
});

app.patch("/pickup-plan/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (body.status != null && !["rencana", "selesai", "batal"].includes(String(body.status))) {
    return c.json({ error: "status harus rencana|selesai|batal" }, 400);
  }
  if (body.tanggal != null && !isIsoDate(String(body.tanggal))) {
    return c.json({ error: "tanggal harus tanggal valid (YYYY-MM-DD)" }, 400);
  }
  if (body.kurir_wa_number != null && !(await resolveKurir(String(body.kurir_wa_number)))) {
    return c.json({ error: "kurir tidak ada di roster Kirim Tagih aktif" }, 400);
  }
  if ((body.status === "batal" || body.tanggal != null) && (await planSudahJalan(c.req.param("id")))) {
    return c.json({ error: "trip sudah #KIRIM lewat WA — tak bisa dibatalkan/digeser" }, 409);
  }
  const row = await updatePickupPlan(c.req.param("id"), {
    status: body.status == null ? undefined : (String(body.status) as "rencana" | "selesai" | "batal"),
    tanggal: body.tanggal == null ? undefined : String(body.tanggal),
    catatan: body.catatan == null ? undefined : String(body.catatan),
    kurir_wa_number: body.kurir_wa_number == null ? undefined : String(body.kurir_wa_number),
  });
  return row ? c.json(row) : c.json({ error: "plan tak ditemukan" }, 404);
});

app.delete("/pickup-plan/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (await planSudahJalan(c.req.param("id"))) {
    return c.json({ error: "trip sudah #KIRIM lewat WA — tak bisa dihapus" }, 409);
  }
  const ok = await deletePickupPlan(c.req.param("id"));
  return ok ? c.json({ ok: true }) : c.json({ error: "plan tak ditemukan" }, 404);
});

// Pratinjau verifikasi (tanpa kirim WA, tanpa menandai) — tombol "cek sekarang".
app.get("/pickup-plan/:id/previsit", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const t = await previewPreVisit(c.req.param("id"));
  return t ? c.json(t) : c.json({ error: "plan tak ditemukan" }, 404);
});

// Trigger manual cron H-1 (dipakai test & recovery kalau scheduler mati).
// `tanggal` opsional — default besok (WIB); dipakai kalau cron terlewat semalam.
app.post("/pickup-plan/previsit/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown> = {};
  try { body = await c.req.json(); } catch { /* body opsional */ }
  if (body.tanggal != null && !isIsoDate(String(body.tanggal))) {
    return c.json({ error: "tanggal harus tanggal valid (YYYY-MM-DD)" }, 400);
  }
  return c.json(await runPreVisitCheck({
    to: body.to == null ? undefined : String(body.to),
    tanggal: body.tanggal == null ? undefined : String(body.tanggal),
  }));
});

// Monitoring revenue ter-faktur per customer (total/faktur/transaksi terakhir/dormant).
app.get("/customers/revenue", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await customersRevenue(await scopeOf(c)));
});

// Win-back: customer dormant ≥ ?days (default 60), prioritas revenue historis.
app.get("/customers/dormant", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await dormantCustomers(Number(c.req.query("days")) || 60, await scopeOf(c)));
});

// F77 Churn Early Warning — klasifikasi 3-tier per customer (active/risk/watch).
// ?days=N ambang no-order (default 60). Read-only (Fase 1, tanpa WA/cron).
app.get("/customers/churn", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await churnCustomers(Number(c.req.query("days")) || 60, await scopeOf(c)));
});

// Rincian revenue per bulan satu customer (on-demand). ?months=N (default 12).
app.get("/customers/:id/monthly", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = c.req.param("id");
  if (!id || Number.isNaN(Number(id))) return c.json({ error: "id invalid" }, 400);
  const months = Math.min(Math.max(Number(c.req.query("months")) || 12, 1), 36);
  return c.json(await customerMonthly(id, months, await scopeOf(c)));
});

// ── Pipeline read model (dashboard): deal per-stage ──
app.get("/pipeline", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // Row-level scope via x-user-id (AM → deal sendiri, HoD → cabang, admin → semua).
  return c.json(await getPipeline(await scopeOf(c)));
});

// F1-SPT: transisi stage satu deal (drag kanban / aksi manual). Write-guard +
// gate Closing-Lost (loss_reason wajib) + timeline spt_state_log. Body:
// { to_stage: string, loss_reason?: string, note?: string }.
app.patch("/deals/:id/stage", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await scopeOf(c);
  const body = await c.req.json().catch(() => ({}));
  const toStage = typeof body?.to_stage === "string" ? body.to_stage : "";
  if (!toStage) return c.json({ error: "to_stage wajib" }, 400);
  try {
    const res = await transitionStage(c.req.param("id"), toStage, scope, {
      lossReason: typeof body?.loss_reason === "string" ? body.loss_reason : undefined,
      note: typeof body?.note === "string" ? body.note : undefined,
    });
    return c.json(res);
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400 | 403 | 404);
    throw e;
  }
});

// F174: catatan follow-up tanpa pindah tahap → Riwayat + melepas Dormant.
// Write-guard sama dengan transisi stage. Body: { note: string }.
app.post("/deals/:id/notes", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  try {
    const res = await addDealNote(c.req.param("id"), await scopeOf(c), typeof body?.note === "string" ? body.note : "");
    return c.json(res, 201);
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400 | 403 | 404 | 409);
    throw e;
  }
});

// Multi-Opsi (#1964, 274): tambah opsi alternatif untuk kebutuhan yang sama, dan pilih
// opsi utama (satu-satunya yang dihitung di nilai pipeline). Write-guard = transisi stage.
app.post("/deals/:id/opsi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json(await tambahOpsi(c.req.param("id"), await scopeOf(c), body ?? {}), 201);
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400 | 403 | 404 | 409);
    throw e;
  }
});

app.post("/deals/:id/opsi-utama", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await jadikanOpsiUtama(c.req.param("id"), await scopeOf(c)));
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 403 | 404 | 409);
    throw e;
  }
});

// F1-SPT: panel approval Lost. GET daftar deal loss_status='pending' yg boleh
// diputus user ini (HoD cabangnya / admin semua; AM → kosong).
app.get("/deals/loss-approvals", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ pending: await listPendingLosses(await scopeOf(c)) });
});

// Putus loss pending. Body: { decision: "approved"|"rejected", note?: string }.
// approved → tetap Closing-Lost (loss_status=approved). rejected → deal balik ke
// stage sebelum Lost. Guard: hanya HoD/admin (AM ditolak 403).
app.patch("/deals/:id/loss-approval", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const scope = await scopeOf(c);
  const body = await c.req.json().catch(() => ({}));
  const decision = body?.decision === "approved" || body?.decision === "rejected" ? body.decision : "";
  if (!decision) return c.json({ error: "decision wajib (approved/rejected)" }, 400);
  try {
    const res = await decideLoss(c.req.param("id"), decision, scope, typeof body?.note === "string" ? body.note : undefined);
    return c.json(res);
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400 | 403 | 404 | 409);
    throw e;
  }
});

// F1-SPT: riwayat perpindahan stage + approval Lost satu deal (spt_state_log).
app.get("/deals/:id/timeline", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const entries = await getDealTimeline(c.req.param("id"), await scopeOf(c));
    return c.json({ entries });
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 403 | 404);
    throw e;
  }
});

// F1-SPT: CRUD deal. POST buat deal baru (stage awal Prospecting), PATCH edit field
// (whitelist, write-guard), DELETE hapus (admin only, + spt_state_log).
app.post("/deals", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json(await createDeal(await scopeOf(c), body ?? {}), 201);
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400 | 403);
    throw e;
  }
});

// Kandidat AM untuk penunjukan di form deal (HoD = AM cabang timnya; AM = kosong).
app.get("/deals-am", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ am: await listOwnerCandidates(await scopeOf(c)) });
});

app.patch("/deals/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json(await updateDeal(c.req.param("id"), await scopeOf(c), body ?? {}));
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 400 | 403 | 404);
    throw e;
  }
});

app.delete("/deals/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await deleteDeal(c.req.param("id"), await scopeOf(c)));
  } catch (e) {
    if (e instanceof DealError) return c.json({ error: e.message }, e.status as 403 | 404);
    throw e;
  }
});

// ── HITL gate (D6): antrian konfirmasi untuk match ambiguous ──
app.get("/hitl", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") ?? "pending";
  const rows = await listHitl(status);
  return c.json({ status, count: rows.length, items: rows });
});

app.post("/hitl/resolve", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    id?: string;
    decision?: "approve" | "reject";
    chosen_deal_id?: string;
    approver_id?: string;
    chosen_ref?: { kind: "deal" | "accurate_customer"; ref_id: string };
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.id || (body.decision !== "approve" && body.decision !== "reject")) {
    return c.json({ error: "id + decision (approve|reject) wajib" }, 400);
  }
  const r = await resolveHitl(body.id, {
    decision: body.decision,
    chosen_deal_id: body.chosen_deal_id,
    approver_id: body.approver_id,
    chosen_ref: body.chosen_ref,
  });
  return c.json(r, r.ok ? 200 : 400);
});

// ── F43 Kurir Performance (Shipping) — baca-saja atas shipment_tracking ──
// Data dari WA #KIRIM/#TERIMA/#BAST (lihat repo/courier-performance.ts).
app.get("/courier-performance/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const from = c.req.query("from") ?? undefined;
  const to = c.req.query("to") ?? undefined;
  return c.json(await getKurirPerformaSummary({ from, to }));
});

// ── F44 Document Print Spec Standardizer (Shipping) ──
// created_by dipercaya dari BFF (identitas/gating di layer WEB).
app.get("/print-specs", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const activeQ = c.req.query("is_active");
  const isActive = activeQ === "true" ? true : activeQ === "false" ? false : undefined;
  return c.json(await listPrintSpecs({ isActive }));
});

app.post("/print-specs", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    document_type?: string; paper_size?: PaperSize; orientation?: Orientation;
    margin_top_mm?: number; margin_right_mm?: number; margin_bottom_mm?: number; margin_left_mm?: number;
    font_family?: string; font_size_pt?: number; has_letterhead?: boolean;
    header_spec?: string | null; footer_spec?: string | null; notes?: string | null;
    created_by?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.document_type?.trim()) return c.json({ error: "document_type wajib diisi" }, 400);
  try {
    const created = await createPrintSpec({ ...body, document_type: body.document_type });
    return c.json(created, 201);
  } catch (e) {
    if (e instanceof PrintSpecError) return c.json({ error: e.message }, e.status as 400 | 409);
    throw e;
  }
});

app.get("/print-specs/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getPrintSpec(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.patch("/print-specs/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    document_type?: string; paper_size?: PaperSize; orientation?: Orientation;
    margin_top_mm?: number; margin_right_mm?: number; margin_bottom_mm?: number; margin_left_mm?: number;
    font_family?: string; font_size_pt?: number; has_letterhead?: boolean;
    header_spec?: string | null; footer_spec?: string | null; notes?: string | null;
    is_active?: boolean;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  try {
    const updated = await updatePrintSpec(c.req.param("id"), body);
    return c.json(updated);
  } catch (e) {
    if (e instanceof PrintSpecError) return c.json({ error: e.message }, e.status as 400 | 404 | 409);
    throw e;
  }
});

app.delete("/print-specs/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const result = await deletePrintSpec(c.req.param("id"));
  return c.json(result, result.deleted ? 200 : 404);
});

// ── Instalasi Alat Lifecycle (F22, AFTERSALES) — checklist 5 langkah sekuensial:
// PO control → SJ → Teknisi assign → Training done → BAST. ──
app.get("/teknisi-roster", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const teknisi = await listTeknisi();
  return c.json({ count: teknisi.length, teknisi });
});

app.post("/service-tickets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    complaint_text?: string;
    customer_id?: number | string | null;
    customer_name?: string;
    area?: string;
    severity?: string;
    teknisi_id?: string;
    by?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.complaint_text?.trim()) return c.json({ error: "complaint_text wajib" }, 400);
  // customer_id SENGAJA opsional — tiket boleh tanpa customer (lihat migrasi
  // 163). Tapi kalau diisi dan tak sah, createTicket melempar → 400: "id
  // ngawur" itu salah input, dan tiketnya TIDAK boleh diam-diam tersimpan
  // tanpa tautan seolah user tak memilih apa pun.
  try {
    const ticket = await createTicket({
      complaint_text: body.complaint_text,
      customer_id: body.customer_id ?? null,
      customer_name: body.customer_name,
      area: body.area,
      severity: body.severity,
      teknisi_id: body.teknisi_id || null,
      by: body.by ?? null,
      source: "manual",
    });
    return c.json(ticket, 201);
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "gagal membuat tiket" }, 400);
  }
});

app.get("/service-tickets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const tickets = await listTickets(c.req.query("status") || undefined);
  return c.json({ count: tickets.length, tickets });
});

// Kotak masuk: pesan WA grup customer + grup tambahan yang belum jadi tiket
// (issue #2566). Didaftarkan SEBELUM /service-tickets/:id.
app.get("/service-tickets/pesan-masuk", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const hari = Number(c.req.query("hari") ?? 14);
  return c.json(await listPesanMasuk(Number.isFinite(hari) ? hari : 14));
});

app.post("/service-tickets/pesan-masuk/abaikan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { wa_message_id?: string; by?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.wa_message_id) return c.json({ error: "wa_message_id wajib" }, 400);
  return c.json(await abaikanPesan(body.wa_message_id, body.by ?? null));
});

app.post("/service-tickets/pesan-masuk/jadikan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { wa_message_id?: string; complaint_text?: string; customer_id?: number | string | null; severity?: string; teknisi_id?: string; by?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.wa_message_id) return c.json({ error: "wa_message_id wajib" }, 400);
  try {
    const ticket = await ticketDariPesan({
      wa_message_id: body.wa_message_id,
      complaint_text: body.complaint_text,
      customer_id: body.customer_id ?? null,
      severity: body.severity,
      teknisi_id: body.teknisi_id || null,
      by: body.by ?? null,
    });
    return c.json(ticket, 201);
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : "gagal membuat tiket" }, 400);
  }
});

app.get("/service-tickets/grup-sumber", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listGrupSumber());
});

app.post("/service-tickets/grup-sumber", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { group_jid?: string; by?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await tambahGrupSumber(String(body.group_jid ?? ""), body.by ?? null);
  return c.json(r, r.ok ? 200 : 400);
});

app.delete("/service-tickets/grup-sumber/:jid", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await hapusGrupSumber(c.req.param("jid")));
});

app.get("/service-tickets/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const t = await getTicketById(c.req.param("id"));
  return t ? c.json(t) : c.json({ error: "ticket tidak ditemukan" }, 404);
});

// Penugasan manual (E7): tiket perlu review / ganti teknisi. by = nama pelaku dari BFF.
app.post("/service-tickets/:id/assign", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { teknisi_id?: string; by?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.teknisi_id) return c.json({ error: "teknisi_id wajib" }, 400);
  const r = await assignTicketManual(c.req.param("id"), body.teknisi_id, body.by ?? null);
  return r.ok ? c.json(r.ticket) : c.json({ error: r.error }, r.error === "ticket tidak ditemukan" ? 404 : 400);
});

app.post("/service-tickets/:id/resolve", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { note?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // note opsional
  }
  const r = await resolveTicket(c.req.param("id"), body.note);
  return c.json(r, r.ok ? 200 : 400);
});

// ── F39 Supplier ETA Tracker ──
// ── F36 Inbound Receiving Checklist ──
const INBOUND_RECEIVING_STATUSES: InboundReceivingStatus[] = ["in_progress", "completed"];

app.get("/inbound-receiving", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status");
  const rows = await listInboundReceiving({
    status: INBOUND_RECEIVING_STATUSES.includes(status as InboundReceivingStatus) ? (status as InboundReceivingStatus) : undefined,
    vendorId: c.req.query("vendor_id") || undefined,
    cabang: c.req.query("cabang") || undefined,
  });
  return c.json({ count: rows.length, rows });
});

// F36 (206) — penerimaan barang dicatat di Accurate; checklist inbound dibuat
// otomatis oleh sinkron receive-item. Input manual ditutup (satu sumber).
app.post("/inbound-receiving", (c) =>
  c.json({ error: "Penerimaan barang dicatat di Accurate — checklist-nya muncul otomatis setelah sinkron." }, 409),
);

// Kartu KPI, diagregasi di SQL atas SELURUH penerimaan (bukan rows.filter
// atas daftar ?limit=1000). Didaftarkan SEBELUM /inbound-receiving/:id.
app.get("/inbound-receiving/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await inboundReceivingSummary());
});

app.get("/inbound-receiving/sync-status", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ configured: accurateConfigured(), running: receiveItemSyncBusy(), ...(await inboundReceivingSyncState()) });
});

app.get("/inbound-receiving/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getInboundReceiving(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.patch("/inbound-receiving/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: InboundReceivingUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.status && !INBOUND_RECEIVING_STATUSES.includes(body.status)) {
    return c.json({ error: "status tidak valid" }, 400);
  }
  try {
    const row = await updateInboundReceiving(c.req.param("id"), body);
    return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof InboundReceivingError) return c.json({ error: e.message }, e.status as 400);
    throw e;
  }
});

app.delete("/inbound-receiving/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = await deleteInboundReceiving(c.req.param("id"));
    return c.json(r, r.deleted ? 200 : 404);
  } catch (e) {
    if (e instanceof InboundReceivingError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.post("/inbound-receiving/:id/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { label?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.label?.trim()) return c.json({ error: "label wajib" }, 400);
  try {
    const row = await addInboundReceivingItem(c.req.param("id"), body.label.trim());
    return row ? c.json(row, 201) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof InboundReceivingError) return c.json({ error: e.message }, e.status as 400);
    throw e;
  }
});

app.patch("/inbound-receiving/:id/items/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: InboundReceivingItemUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  try {
    const row = await updateInboundReceivingItem(c.req.param("id"), c.req.param("itemId"), body);
    return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof InboundReceivingError) return c.json({ error: e.message }, e.status as 400);
    throw e;
  }
});

app.delete("/inbound-receiving/:id/items/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = await deleteInboundReceivingItem(c.req.param("id"), c.req.param("itemId"));
    return c.json(r, r.deleted ? 200 : 404);
  } catch (e) {
    if (e instanceof InboundReceivingError) return c.json({ error: e.message }, e.status as 400);
    throw e;
  }
});

// ── F51 Dana Ops / Petty Cash Realization (General Affairs) ──
const DANA_OPS_STATUSES: DanaOpsStatus[] = ["in_progress", "realized"];

app.get("/dana-ops", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status");
  if (status && !DANA_OPS_STATUSES.includes(status as DanaOpsStatus)) {
    return c.json({ error: `status harus salah satu dari ${DANA_OPS_STATUSES.join(", ")}` }, 400);
  }
  const rows = await listDanaOps({
    status: status as DanaOpsStatus | undefined,
    cabang: c.req.query("cabang") || undefined,
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
  });
  return c.json({ count: rows.length, rows });
});

app.post("/dana-ops", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: DanaOpsInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.requested_by || !body.purpose || body.amount_requested == null) {
    return c.json({ error: "requested_by, purpose, amount_requested wajib" }, 400);
  }
  try {
    const row = await createDanaOps(body);
    return c.json(row, 201);
  } catch (e) {
    if (e instanceof DanaOpsError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.get("/dana-ops/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getDanaOps(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.patch("/dana-ops/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: DanaOpsUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (body.status && !DANA_OPS_STATUSES.includes(body.status)) {
    return c.json({ error: `status harus salah satu dari ${DANA_OPS_STATUSES.join(", ")}` }, 400);
  }
  const row = await updateDanaOps(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/dana-ops/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteDanaOps(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.post("/dana-ops/:id/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: DanaOpsItemInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.description || body.amount == null) return c.json({ error: "description, amount wajib" }, 400);
  const row = await addDanaOpsItem(c.req.param("id"), body);
  return row ? c.json(row, 201) : c.json({ error: "dana_ops tidak ditemukan" }, 404);
});

app.patch("/dana-ops/:id/items/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: DanaOpsItemUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const row = await updateDanaOpsItem(c.req.param("id"), c.req.param("itemId"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/dana-ops/:id/items/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteDanaOpsItem(c.req.param("id"), c.req.param("itemId"));
  return c.json(r, r.deleted ? 200 : 404);
});

// ── F33 Kas Station Reconcile Harian Cabang (Finance) — kas harian per station →
// rekap mingguan (Senin–Minggu) → pengajuan ke pusat → approve/reject → realisasi.
// Izin ditegakkan di BFF (apps/web/src/app/api/kas-station/**); pelaku dikirim BFF
// lewat body (`actor`). Tabel belum dimigrasi → 503 migration_pending.
// Cakupan cabang ditegakkan di sini dari x-user-id (cakupanKasStation): user station
// hanya cabangnya; record cabang lain = 404 (tidak membocorkan keberadaan).
async function kasStationBody(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    // Body kosong = objek kosong (mis. submit tanpa isian), bukan galat.
    const teks = await c.req.text();
    body = teks.trim() === "" ? {} : JSON.parse(teks);
  } catch { throw new KasStationError(400, "invalid JSON body"); }
  if (body == null || typeof body !== "object" || Array.isArray(body)) throw new KasStationError(400, "body harus berupa objek JSON");
  if (kasMengandungNul(body)) throw new KasStationError(400, "teks tidak boleh mengandung karakter NUL (\\u0000)");
  return body as Record<string, unknown>;
}

async function kasStationJalankan(c: Context, fn: () => Promise<Response>): Promise<Response> {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  if (kasMengandungNul(c.req.query())) return c.json({ error: "parameter tidak boleh mengandung karakter NUL" }, 400);
  try {
    return await fn();
  } catch (e) {
    if (e instanceof KasStationError) return c.json({ error: e.message }, e.status as 400 | 403 | 404 | 409 | 422);
    if (isKasMigrationPending(e)) return c.json({ error: "migration_pending" }, 503);
    if (isKasNumericOverflow(e)) return c.json({ error: "total nominal melebihi batas yang didukung" }, 422);
    throw e;
  }
}

const kasStationLimit = (c: Context): number | undefined => {
  const v = c.req.query("limit");
  return v === undefined ? undefined : Number(v);
};

const kasCakupan = (c: Context): Promise<CakupanKas> => cakupanKasStation(c.req.header("x-user-id"));

// Record (by id) di luar cabang user → 404, sama dengan tidak ada.
async function kasPastikanCabang(c: Context, muatCabang: (id: string) => Promise<string | null>): Promise<void> {
  const cak = await kasCakupan(c);
  if (cak.semua) return;
  if (!bolehKasCabang(cak, await muatCabang(c.req.param("id") ?? ""))) throw new KasStationError(404, "tidak ditemukan");
}

// Filter cabang daftar: user station dipaksa ke cabangnya (param query diabaikan);
// null = tanpa cabang → hasil kosong.
async function kasFilterCabang(c: Context): Promise<string | undefined | null> {
  const cak = await kasCakupan(c);
  return cak.semua ? c.req.query("cabang") || undefined : cak.cabang;
}

app.get("/kas-station/cabang", (c) => kasStationJalankan(c, async () => {
  const cak = await kasCakupan(c);
  return c.json({ cabang: cak.semua ? await listKasCabang() : cak.cabang ? [cak.cabang] : [] });
}));

// Ringkasan per station (saldo terakhir, aktivitas 7 hari, rekap menunggu/belum realisasi).
// User station hanya melihat cabangnya; akun tanpa cabang = daftar kosong.
app.get("/kas-station/ringkasan", (c) => kasStationJalankan(c, async () => {
  const cabang = await kasFilterCabang(c);
  if (cabang === null) return c.json({ rows: [] });
  return c.json({ rows: await ringkasanKasStation(cabang) });
}));

app.get("/kas-station/harian", (c) => kasStationJalankan(c, async () => {
  const cabang = await kasFilterCabang(c);
  if (cabang === null) return c.json({ count: 0, rows: [] });
  const rows = await listKasHarian({
    cabang,
    dari: c.req.query("dari") || undefined,
    sampai: c.req.query("sampai") || undefined,
    limit: kasStationLimit(c),
  });
  return c.json({ count: rows.length, rows });
}));

app.post("/kas-station/harian", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  cekKasCabangTulis(await kasCakupan(c), body.cabang);
  const row = await createKasHarian({
    cabang: body.cabang, tanggal: body.tanggal, saldo_awal: body.saldo_awal, saldo_fisik: body.saldo_fisik,
    keterangan: body.keterangan, transaksi: body.transaksi as never, created_by: body.actor as string | undefined,
  });
  return c.json(row, 201);
}));

app.get("/kas-station/harian/:id", (c) => kasStationJalankan(c, async () => {
  await kasPastikanCabang(c, cabangKasHarian);
  const row = await getKasHarian(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

app.patch("/kas-station/harian/:id", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  await kasPastikanCabang(c, cabangKasHarian);
  const row = await updateKasHarian(c.req.param("id"), {
    saldo_fisik: body.saldo_fisik, keterangan: body.keterangan, saldo_awal: body.saldo_awal,
    updated_by: body.actor as string | undefined,
  });
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

app.delete("/kas-station/harian/:id", (c) => kasStationJalankan(c, async () => {
  await kasPastikanCabang(c, cabangKasHarian);
  const r = await deleteKasHarian(c.req.param("id"), c.req.query("actor"));
  return c.json(r, r.deleted ? 200 : 404);
}));

app.post("/kas-station/harian/:id/transaksi", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  await kasPastikanCabang(c, cabangKasHarian);
  const row = await addKasTransaksi(c.req.param("id"), {
    jenis: body.jenis, nominal: body.nominal, uraian: body.uraian, bukti_ref: body.bukti_ref,
    created_by: body.actor as string | undefined,
  });
  return row ? c.json(row, 201) : c.json({ error: "catatan kas harian tidak ditemukan" }, 404);
}));

app.patch("/kas-station/harian/:id/transaksi/:trxId", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  await kasPastikanCabang(c, cabangKasHarian);
  const row = await updateKasTransaksi(c.req.param("id"), c.req.param("trxId"), {
    jenis: body.jenis, nominal: body.nominal, uraian: body.uraian, bukti_ref: body.bukti_ref,
    updated_by: body.actor as string | undefined,
  });
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

app.delete("/kas-station/harian/:id/transaksi/:trxId", (c) => kasStationJalankan(c, async () => {
  await kasPastikanCabang(c, cabangKasHarian);
  const r = await deleteKasTransaksi(c.req.param("id"), c.req.param("trxId"), c.req.query("actor"));
  return c.json(r, r.deleted ? 200 : 404);
}));

app.get("/kas-station/rekap", (c) => kasStationJalankan(c, async () => {
  const cabang = await kasFilterCabang(c);
  if (cabang === null) return c.json({ count: 0, rows: [] });
  const rows = await listKasRekap({
    cabang,
    status: c.req.query("status") || undefined,
    limit: kasStationLimit(c),
  });
  return c.json({ count: rows.length, rows });
}));

app.post("/kas-station/rekap", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  cekKasCabangTulis(await kasCakupan(c), body.cabang);
  const row = await buatKasRekap({ cabang: body.cabang, periode_awal: body.periode_awal, created_by: body.actor as string | undefined });
  return c.json(row, 201);
}));

app.get("/kas-station/rekap/:id", (c) => kasStationJalankan(c, async () => {
  await kasPastikanCabang(c, cabangKasRekap);
  const row = await getKasRekap(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

app.post("/kas-station/rekap/:id/submit", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  await kasPastikanCabang(c, cabangKasRekap);
  const row = await submitKasRekap(c.req.param("id"), body.actor as string | undefined);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

// decide & realisasi = aksi pusat (BFF: kas-station-review edit) → tanpa cakupan cabang.
app.post("/kas-station/rekap/:id/decide", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  const row = await decideKasRekap(c.req.param("id"), body.decision, body.note, body.actor as string | undefined);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

app.post("/kas-station/rekap/:id/realisasi", (c) => kasStationJalankan(c, async () => {
  const body = await kasStationBody(c);
  const row = await realisasiKasRekap(c.req.param("id"), body.realisasi_nominal, body.actor as string | undefined);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
}));

// ── Instalasi Alat Lifecycle (F22, AFTERSALES) — checklist 5 langkah sekuensial:
// PO control → SJ → Teknisi assign → Training done → BAST. ──
// ── Sertifikat kalibrasi (migrasi 347, issue #2566): upload PDF → diurai services/ai
// TANPA LLM → SN dicocokkan ke Populasi Alat/Instalasi. Izin dijaga BFF (menu
// /maintenance); `oleh` dari sesi. ──
const kalibrasiErr = (c: Context, e: unknown) => {
  if (e instanceof KalibrasiError) return c.json({ error: e.message }, e.status);
  throw e;
};
app.get("/kalibrasi-sertifikat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listSertifikat();
  return c.json({ count: rows.length, rows });
});
app.post("/kalibrasi-sertifikat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: "invalid multipart body" }, 400);
  }
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "file wajib diisi" }, 400);
  if (file.size > MAKS_SERTIFIKAT) return c.json({ error: "file maksimal 8 MB" }, 400);
  const oleh = typeof body.oleh === "string" && body.oleh.trim() ? body.oleh.trim() : null;
  try {
    return c.json(await unggahSertifikat({ nama: file.name, buf: new Uint8Array(await file.arrayBuffer()) }, oleh), 201);
  } catch (e) { return kalibrasiErr(c, e); }
});
app.patch("/kalibrasi-sertifikat/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const oleh = typeof body.oleh === "string" && body.oleh.trim() ? body.oleh.trim() : null;
  try { return c.json(await ubahSertifikat(c.req.param("id"), body, oleh)); } catch (e) { return kalibrasiErr(c, e); }
});
app.delete("/kalibrasi-sertifikat/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try { return c.json(await hapusSertifikat(c.req.param("id"))); } catch (e) { return kalibrasiErr(c, e); }
});
app.get("/kalibrasi-sertifikat/:id/berkas", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const d = await bacaBerkasSertifikat(c.req.param("id"));
    const ascii = d.nama.replace(/[^\x20-\x7e]/g, "_");
    return c.body(new Uint8Array(d.buf), 200, {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.nama)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  } catch (e) { return kalibrasiErr(c, e); }
});

app.get("/maintenance/eligible-units", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const units = await listEligibleUnits();
  return c.json({ count: units.length, units });
});

app.post("/maintenance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    installation_unit_id?: string;
    interval_bulan?: number;
    reference_date?: string;
    teknisi_id?: string;
    teknisi_name?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.installation_unit_id || !body.interval_bulan || body.interval_bulan <= 0) {
    return c.json({ error: "installation_unit_id + interval_bulan (>0) wajib" }, 400);
  }
  const r = await createSchedule({
    installation_unit_id: body.installation_unit_id,
    interval_bulan: body.interval_bulan,
    reference_date: body.reference_date,
    teknisi_id: body.teknisi_id,
    teknisi_name: body.teknisi_name,
  });
  return c.json(r, "ok" in r && r.ok === false ? 400 : 201);
});

app.get("/maintenance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const schedules = await listSchedules(c.req.query("status") || undefined);
  return c.json({ count: schedules.length, schedules });
});

app.get("/maintenance/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const s = await getScheduleById(c.req.param("id"));
  return s ? c.json(s) : c.json({ error: "schedule tidak ditemukan" }, 404);
});

app.post("/maintenance/:id/done", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { catatan?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // catatan opsional
  }
  const r = await markDone(c.req.param("id"), body.catatan);
  return c.json(r, r.ok ? 200 : 400);
});

// ── F134 ATK Master (General Affairs) — Categories + Suppliers + Items ──
app.get("/atk/categories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAtkCategories();
  return c.json({ count: rows.length, rows });
});

app.post("/atk/categories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkCategoryInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.name) return c.json({ error: "name wajib" }, 400);
  const row = await createAtkCategory(body);
  return c.json(row, 201);
});

app.patch("/atk/categories/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkCategoryUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const row = await updateAtkCategory(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/atk/categories/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteAtkCategory(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.get("/atk/suppliers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAtkSuppliers();
  return c.json({ count: rows.length, rows });
});

app.post("/atk/suppliers", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkSupplierInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.name) return c.json({ error: "name wajib" }, 400);
  const row = await createAtkSupplier(body);
  return c.json(row, 201);
});

app.patch("/atk/suppliers/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkSupplierUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const row = await updateAtkSupplier(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/atk/suppliers/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteAtkSupplier(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.get("/atk/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAtkItems();
  return c.json({ count: rows.length, rows });
});

app.post("/atk/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkItemInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.name || !body.unit) return c.json({ error: "name, unit wajib" }, 400);
  if (body.transaction_category && !ATK_TRANSACTION_CATEGORIES.includes(body.transaction_category)) {
    return c.json({ error: "transaction_category harus 'barang' atau 'materai'" }, 400);
  }
  // GAP-05 (ditemukan re-test 2026-09-07): min_stock negatif dulu diterima
  // diam-diam — ambang stok minimum negatif tak masuk akal & bikin
  // is_low_stock tak pernah menyala (current_stock selalu > negatif).
  if (body.min_stock != null && Number(body.min_stock) < 0) {
    return c.json({ error: "min_stock tidak boleh negatif" }, 400);
  }
  const row = await createAtkItem(body);
  return c.json(row, 201);
});

app.patch("/atk/items/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkItemUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (body.transaction_category && !ATK_TRANSACTION_CATEGORIES.includes(body.transaction_category)) {
    return c.json({ error: "transaction_category harus 'barang' atau 'materai'" }, 400);
  }
  if (body.min_stock != null && Number(body.min_stock) < 0) {
    return c.json({ error: "min_stock tidak boleh negatif" }, 400);
  }
  const row = await updateAtkItem(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/atk/items/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteAtkItem(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

// ── F134 ATK Master (General Affairs) — Categories + Suppliers + Items ──
const ATK_MOVEMENT_TYPES: AtkMovementType[] = ["in", "out"];

app.get("/atk/stock-movements", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAtkStockMovements();
  return c.json({ count: rows.length, rows });
});

app.post("/atk/stock-movements", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkStockMovementInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.item_id || !body.movement_type || body.qty == null) {
    return c.json({ error: "item_id, movement_type, qty wajib" }, 400);
  }
  if (!ATK_MOVEMENT_TYPES.includes(body.movement_type)) {
    return c.json({ error: "movement_type harus 'in' atau 'out'" }, 400);
  }
  if (Number(body.qty) <= 0) return c.json({ error: "qty harus > 0" }, 400);
  try {
    const row = await createAtkStockMovement(body);
    return c.json(row, 201);
  } catch (e) {
    if (e instanceof AtkStockMovementError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.patch("/atk/stock-movements/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkStockMovementUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (body.movement_type && !ATK_MOVEMENT_TYPES.includes(body.movement_type)) {
    return c.json({ error: "movement_type harus 'in' atau 'out'" }, 400);
  }
  if (body.qty != null && Number(body.qty) <= 0) return c.json({ error: "qty harus > 0" }, 400);
  try {
    const row = await updateAtkStockMovement(c.req.param("id"), body);
    return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof AtkStockMovementError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.delete("/atk/stock-movements/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = await deleteAtkStockMovement(c.req.param("id"));
    return c.json(r, r.deleted ? 200 : 404);
  } catch (e) {
    if (e instanceof AtkStockMovementError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.get("/atk/stock-levels", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAtkStockLevels();
  return c.json({ count: rows.length, rows });
});

// ── Tracking Pengiriman Digital (F12, SHIPPING) — state machine sederhana
// draft → dikirim → bast (TTF diabaikan, arahan Direktur). Dipicu manual via
// web ATAU WA hashtag #KIRIM/#BAST (match by sj_number, lihat repo/inbound.ts). ──
app.post("/shipment-tracking", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    sj_number?: string;
    customer_name?: string;
    cabang?: string;
    driver_name?: string;
    driver_wa_number?: string;
    created_by?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.sj_number || !body.customer_name) {
    return c.json({ error: "sj_number + customer_name wajib" }, 400);
  }
  const dupeActive = await findActiveBySjNumber(body.sj_number);
  if (dupeActive) {
    return c.json(
      {
        error: `SJ ${body.sj_number} masih aktif (status "${dupeActive.status}") — selesaikan (bast) dulu sebelum membuat SJ baru dengan nomor yang sama, atau pakai nomor lain`,
      },
      409,
    );
  }
  const r = await createShipment({
    sj_number: body.sj_number,
    customer_name: body.customer_name,
    cabang: body.cabang,
    driver_name: body.driver_name,
    driver_wa_number: body.driver_wa_number,
    created_by: body.created_by,
  });
  return c.json(r, 201);
});

app.get("/shipment-tracking", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listShipments(c.req.query("status") || undefined, c.req.query("q") || undefined);
  return c.json({ count: rows.length, shipments: rows });
});

app.get("/shipment-tracking/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await getShipmentById(c.req.param("id"));
  return r ? c.json(r) : c.json({ error: "shipment tidak ditemukan" }, 404);
});

app.post("/shipment-tracking/:id/kirim", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { by?: string; lat?: number; lon?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // semua field opsional
  }
  const r = await markShipmentKirim(c.req.param("id"), { by: body.by, lat: body.lat, lon: body.lon });
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/shipment-tracking/:id/bast", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { by?: string; lat?: number; lon?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // semua field opsional
  }
  const r = await markShipmentBast(c.req.param("id"), { by: body.by, lat: body.lat, lon: body.lon });
  return c.json(r, r.ok ? 200 : 400);
});

// ── Tracking Pengiriman Digital (F12, SHIPPING) — state machine sederhana
// draft → dikirim → bast (TTF diabaikan, arahan Direktur). Dipicu manual via
// web ATAU WA hashtag #KIRIM/#BAST (match by sj_number, lihat repo/inbound.ts). ──
app.post("/shipment-tracking/:id/terima", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { by?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // by opsional
  }
  const r = await markShipmentTerima(c.req.param("id"), { by: body.by });
  return c.json(r, r.ok ? 200 : 400);
});

// ── F134 ATK Master (General Affairs) — Categories + Suppliers + Items ──
app.get("/atk/stock-opname", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAtkStockOpnames();
  return c.json({ count: rows.length, rows });
});

app.post("/atk/stock-opname", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkStockOpnameInput;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  if (!body.item_id || body.counted_qty == null) {
    return c.json({ error: "item_id, counted_qty wajib" }, 400);
  }
  if (Number(body.counted_qty) < 0) return c.json({ error: "counted_qty tidak boleh negatif" }, 400);
  const row = await createAtkStockOpname(body);
  return c.json(row, 201);
});

app.patch("/atk/stock-opname/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: AtkStockOpnameUpdate;
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid JSON body" }, 400); }
  const row = await updateAtkStockOpname(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/atk/stock-opname/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteAtkStockOpname(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

// ── Tracking Pengiriman Digital (F12, SHIPPING) — state machine sederhana
// draft → dikirim → bast (TTF diabaikan, arahan Direktur). Dipicu manual via
// web ATAU WA hashtag #KIRIM/#BAST (match by sj_number, lihat repo/inbound.ts). ──
app.post("/shipment-tracking/:id/bukti", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { by?: string; photo_path?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    // semua field opsional
  }
  const r = await markShipmentBukti(c.req.param("id"), { by: body.by, photo_path: body.photo_path });
  return c.json(r, r.ok ? 200 : 400);
});

// ── F37 Cross-Branch Stock Visibility — stok per gudang + korelasi ke total ──
// Fungsi KEDUA di menu /inventory (fungsi pertama = cek stok agregat, lihat
// GET /accurate/items di atas). Read-only: data masuk lewat importer
// scripts/db/import_stock_branch.py, bukan lewat endpoint ini.
app.get("/stock/batch", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const wh = c.req.query("warehouse");
  if (wh) {
    const known = await listWarehouses();
    if (!known.some((w) => w.kode === wh)) {
      return c.json({ error: `warehouse tak dikenal: ${wh}`, valid: known.map((w) => w.kode) }, 400);
    }
  }
  const tierRaw = c.req.query("tier");
  if (tierRaw && !["30", "60", "90"].includes(tierRaw)) {
    return c.json({ error: "tier harus 30|60|90" }, 400);
  }
  const out = await listStockBatch({
    q: c.req.query("q") ?? undefined,
    warehouse: wh ?? undefined,
    tier: tierRaw ? (Number(tierRaw) as 30 | 60 | 90) : undefined,
    hanyaLewat: c.req.query("lewat") === "1",
    tanpaEd: c.req.query("tanpa_ed") === "1",
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
    offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
  });
  return c.json({ count: out.rows.length, total_rows: out.total_rows, rows: out.rows });
});

app.get("/stock/batch/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await stockBatchSummary());
});

// Trigger manual cron ed-watch (test & recovery kalau scheduler mati).
// `tanggal` opsional — default hari ini WIB; dipakai menguji ambang tanpa
// menunggu tanggal sungguhan bergerak.
app.post("/stock/batch/ed-watch/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown> = {};
  try { body = await c.req.json(); } catch { /* body opsional */ }
  // Validasi inline, sengaja tanpa helper bernama: branch F45 mendeklarasikan
  // `isIsoDate` di file ini juga, jadi helper bernama sama akan bentrok saat
  // kedua branch merge. Regex saja tidak cukup — "2026-13-45" lolos pola tapi
  // mati di cast ::date, jadi dicek round-trip.
  if (body.tanggal != null) {
    const t = String(body.tanggal);
    const d = new Date(`${t}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) {
      return c.json({ error: "tanggal harus tanggal valid (YYYY-MM-DD)" }, 400);
    }
  }
  return c.json(await runEdWatch({
    to: body.to == null ? undefined : String(body.to),
    tanggal: body.tanggal == null ? undefined : String(body.tanggal),
    // Dengan `tanggal` override, penandaan HARUS diminta eksplisit — lihat
    // catatan di runEdWatch: alat uji tak boleh mematikan alert produksi.
    tandai: body.tandai === true,
  }));
});

// ── F134 ATK Master (General Affairs) — Categories + Suppliers + Items ──
const ATK_TRANSACTION_CATEGORIES: AtkTransactionCategory[] = ["barang", "materai"];

// ── F25 Uji Profisiensi Document Registry (Aftersales/Teknis) ──
// Cap ukuran & mime sertifikat ditegakkan di sini (bukan di DB) — belum ada
// arahan eksplisit Direktur soal batas ini, diasumsikan 8MB (wajar utk scan
// PDF/foto sertifikat) + pdf/jpg/jpeg/png saja. Gampang diubah kalau ternyata
// perlu lebih besar/format lain.
const PROFICIENCY_TEST_FILE_MAX_BYTES = 8 * 1024 * 1024;
const PROFICIENCY_TEST_ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/jpg", "image/png"];

function validateProficiencyTestFile(mime?: string | null, base64?: string | null): string | null {
  if (!base64) return null;
  if (!mime || !PROFICIENCY_TEST_ALLOWED_MIME.includes(mime)) {
    return "file harus PDF/JPG/PNG";
  }
  // base64 ~ 4/3 ukuran biner asli — cek kasar sebelum decode penuh.
  if (base64.length * 0.75 > PROFICIENCY_TEST_FILE_MAX_BYTES) {
    return "ukuran file maksimal 8MB";
  }
  return null;
}

// BUG-08 — expired_date < issued_date sebelumnya diterima tanpa validasi
// sama sekali. issued_date opsional (nullable), jadi cuma dibandingkan kalau
// keduanya ada.
function validateProficiencyTestDates(issuedDate: string | null | undefined, expiredDate: string | undefined): string | null {
  if (issuedDate && expiredDate && expiredDate < issuedDate) {
    return "expired_date tidak boleh sebelum issued_date";
  }
  return null;
}

app.get("/aftersales/proficiency-tests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listProficiencyTests();
  return c.json({ count: rows.length, rows });
});

app.post("/aftersales/proficiency-tests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: ProficiencyTestInput;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const rapi = rapikanProficiencyTest(body, true);
  if (!rapi.ok) return c.json({ error: rapi.error }, 400);
  body = rapi.data;
  const dateErr = validateProficiencyTestDates(body.issued_date, body.expired_date);
  if (dateErr) return c.json({ error: dateErr }, 400);
  const fileErr = validateProficiencyTestFile(body.file_mime, body.file_base64);
  if (fileErr) return c.json({ error: fileErr }, 400);
  const row = await createProficiencyTest(body);
  return c.json(row, 201);
});

app.get("/aftersales/proficiency-tests/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getProficiencyTest(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.patch("/aftersales/proficiency-tests/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: ProficiencyTestUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const rapi = rapikanProficiencyTest(body, false);
  if (!rapi.ok) return c.json({ error: rapi.error }, 400);
  body = rapi.data;
  const fileErr = validateProficiencyTestFile(body.file_mime, body.file_base64);
  if (fileErr) return c.json({ error: fileErr }, 400);
  // Validasi thd nilai HASIL MERGE (pola sama BUG-03/vendor-contract) —
  // PATCH parsial (mis. cuma issued_date) tak boleh lolos kalau hasilnya
  // expired_date < issued_date.
  const existing = await getProficiencyTest(c.req.param("id"));
  if (!existing) return c.json({ error: "tidak ditemukan" }, 404);
  const dateErr = validateProficiencyTestDates(
    body.issued_date !== undefined ? body.issued_date : existing.issued_date,
    body.expired_date ?? existing.expired_date,
  );
  if (dateErr) return c.json({ error: dateErr }, 400);
  const row = await updateProficiencyTest(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/aftersales/proficiency-tests/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteProficiencyTest(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.get("/aftersales/proficiency-tests/:id/file", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const file = await getProficiencyTestFile(c.req.param("id"));
  if (!file) return c.json({ error: "file tidak ditemukan" }, 404);
  return new Response(new Uint8Array(file.file_data), {
    headers: {
      "content-type": file.file_mime,
      "content-disposition": `attachment; filename="${encodeURIComponent(file.file_name)}"`,
    },
  });
});

// ── Kendaraan Operasional Log (F50, OPS) — master `vehicle` diseed manual
// (tanpa endpoint create, lihat 149_vehicle_operational_log.sql), entri
// transaksional lewat /vehicles/:id/logs. Alert service/STNK via cron. ──
app.get("/vehicles", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listVehicles(c.req.query("all") !== "true");
  return c.json({ count: rows.length, vehicles: rows });
});

app.post("/vehicles", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    plate_number?: string;
    model?: string;
    sopir_name?: string;
    current_km?: number;
    stnk_expiry?: string;
    service_interval_km?: number;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.plate_number?.trim()) {
    return c.json({ error: "plate_number wajib" }, 400);
  }
  const r = await createVehicle({
    plate_number: body.plate_number,
    model: body.model,
    sopir_name: body.sopir_name,
    current_km: body.current_km,
    stnk_expiry: body.stnk_expiry,
    service_interval_km: body.service_interval_km,
  });
  return "id" in r ? c.json(r, 201) : c.json(r, 400);
});

app.get("/vehicles/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await getVehicleById(c.req.param("id"));
  return r ? c.json(r) : c.json({ error: "kendaraan tidak ditemukan" }, 404);
});

app.patch("/vehicles/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    sopir_name?: string;
    stnk_expiry?: string;
    service_interval_km?: number;
    active?: boolean;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateVehicle(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/vehicles/:id/logs", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listVehicleLogs(c.req.param("id"));
  return c.json({ count: rows.length, logs: rows });
});

app.post("/vehicles/:id/logs", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    log_type?: "km" | "bbm" | "service";
    log_date?: string;
    km?: number;
    bbm_liter?: number;
    bbm_cost?: number;
    note?: string;
    created_by?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.log_type || !["km", "bbm", "service"].includes(body.log_type)) {
    return c.json({ error: "log_type wajib salah satu dari: km, bbm, service" }, 400);
  }
  const r = await createVehicleLog(c.req.param("id"), body as never);
  return c.json(r, "id" in r ? 201 : 400);
});

// Trigger manual alert service-due (km) + STNK H-30 — selain cron terjadwal
// (VEHICLE_ALERT_ENABLED, default off). Berguna buat testing tanpa nunggu
// jadwal cron 08:00 — pola sama /pickup-plan/previsit/run, /lpse-tender/
// reminder/run. Tetap patuh VEHICLE_ALERT_WA_TARGET (kosong = no-op) & WA_DRY_RUN.
app.post("/vehicles/alerts/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await runVehicleAlerts();
  return c.json(r);
});

// ── F25 Uji Profisiensi Document Registry (Aftersales/Teknis) ──
// Cap ukuran & mime sertifikat ditegakkan di sini (bukan di DB) — belum ada
// arahan eksplisit Direktur soal batas ini, diasumsikan 8MB (wajar utk scan
// PDF/foto sertifikat) + pdf/jpg/jpeg/png saja. Gampang diubah kalau ternyata
// perlu lebih besar/format lain.
const GA_UPLOAD_ROOT = resolve(process.env.GA_UPLOAD_DIR ?? `${homedir()}/.wrg-os/uploads/ga-assets`);
const MEDIA_ROOTS = [MEDIA_ROOT, GA_UPLOAD_ROOT];
// ── F132 GA Aset Master ──────────────────────────────────────────────────
app.get("/ga-asset-categories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listCategories(c.req.query("all") !== "true");
  return c.json({ count: rows.length, categories: rows });
});

app.post("/ga-asset-categories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { code?: string; nama?: string; depreciation_years?: number; icon?: string; is_shared?: boolean; default_recur_months?: number };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.code || !body.nama) return c.json({ error: "code & nama wajib diisi" }, 400);
  const r = await createCategory({
    code: body.code,
    nama: body.nama,
    depreciation_years: body.depreciation_years,
    icon: body.icon,
    is_shared: body.is_shared,
    default_recur_months: body.default_recur_months,
  });
  return c.json(r, "error" in r ? 400 : 201);
});

app.patch("/ga-asset-categories/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { nama?: string; depreciation_years?: number; icon?: string; is_shared?: boolean; default_recur_months?: number; active?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateCategory(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/ga-assets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listGaAssets({
    activeOnly: c.req.query("all") !== "true",
    categoryId: c.req.query("category_id") || undefined,
    status: c.req.query("status") || undefined,
    unassigned: c.req.query("unassigned") === "true",
  });
  return c.json({ count: rows.length, assets: rows });
});

app.get("/ga-assets/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getGaAsset(c.req.param("id"));
  if (!row) return c.json({ error: "aset tidak ditemukan" }, 404);
  return c.json(row);
});

// Validasi enum di route SEBELUM hit DB — tanpa ini, nilai di luar CHECK
// constraint (086_ga_asset_master.sql) bocor jadi HTTP 500 + nama constraint
// Postgres mentah (app.onError gak reformat). Sama pola temuan F53.
const GA_ASSET_CONDITIONS = ["baik", "rusak", "kurang_layak_pakai"];
const GA_ASSET_STATUSES = ["active", "in_maintenance", "damaged", "lost", "disposed"];
function validateGaAssetEnums(body: { condition?: unknown; status?: unknown }): string | null {
  if (body.condition != null && !GA_ASSET_CONDITIONS.includes(body.condition as string)) {
    return `condition harus salah satu dari: ${GA_ASSET_CONDITIONS.join(", ")}`;
  }
  if (body.status != null && !GA_ASSET_STATUSES.includes(body.status as string)) {
    return `status harus salah satu dari: ${GA_ASSET_STATUSES.join(", ")}`;
  }
  return null;
}

app.post("/ga-assets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    asset_code?: string; nama?: string; category_id?: string; brand?: string; model?: string; serial_number?: string;
    purchase_date?: string; purchase_price?: number; current_value?: number; warranty_expiry?: string; location?: string;
    department?: string; condition?: string; status?: string; foto_path?: string; dokumen_path?: string; notes?: string;
    is_critical?: boolean;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.nama || !body.category_id) return c.json({ error: "nama & category_id wajib diisi" }, 400);
  const enumError = validateGaAssetEnums(body);
  if (enumError) return c.json({ error: enumError }, 400);
  const r = await createGaAsset(body as Parameters<typeof createGaAsset>[0]);
  return c.json(r, "error" in r ? 400 : 201);
});

app.patch("/ga-assets/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const enumError = validateGaAssetEnums(body);
  if (enumError) return c.json({ error: enumError }, 400);
  const r = await updateGaAsset(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

// ── F52 Tiket IT — DISERAP Helpdesk GA (F139) sejak migrasi 306. Route
// /it-tickets dicabut; tiket kerusakan aset dibuat lewat /ga-tickets + asset_id.

// ── F140 Vendor Management + Contract Expiry Alerts (Purchasing/GA, role min HOD) ──
// Route "/vendor-management" (BUKAN "/vendors") sengaja dipilih beda dari
// "/accurate/vendors" (mirror read-only, dipakai menu Suppliers & autocomplete
// F39) supaya tak tabrakan nama saat branch sibling F39 merge ke dev.
function validateVendorFields(b: Partial<VendorPartnerInput & VendorPartnerUpdate>): string | null {
  if (b.email !== undefined && b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) {
    return "email tidak valid";
  }
  return null;
}

function validateContractFields(b: Partial<VendorContractInput & VendorContractUpdate>): string | null {
  if (b.start_date && b.end_date && b.end_date < b.start_date) {
    return "end_date tidak boleh sebelum start_date";
  }
  if (b.value !== undefined && b.value !== null && !(Number(b.value) >= 0)) {
    return "value tidak boleh negatif";
  }
  return null;
}

app.get("/vendor-management", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listVendors();
  return c.json({ count: rows.length, rows });
});

app.post("/vendor-management", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: VendorPartnerInput;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.name?.trim()) return c.json({ error: "name wajib" }, 400);
  const fieldErr = validateVendorFields(body);
  if (fieldErr) return c.json({ error: fieldErr }, 400);
  const row = await createVendor(body);
  return c.json(row, 201);
});

app.get("/vendor-management/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getVendor(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.patch("/vendor-management/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: VendorPartnerUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const fieldErr = validateVendorFields(body);
  if (fieldErr) return c.json({ error: fieldErr }, 400);
  const row = await updateVendor(c.req.param("id"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/vendor-management/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteVendor(c.req.param("id"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.post("/vendor-management/:id/contracts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const vendorId = c.req.param("id");
  if (!(await getVendor(vendorId))) return c.json({ error: "vendor tidak ditemukan" }, 404);
  let body: VendorContractInput;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const fieldErr = validateContractFields(body);
  if (fieldErr) return c.json({ error: fieldErr }, 400);
  const row = await createVendorContract(vendorId, body);
  return c.json(row, 201);
});

app.patch("/vendor-management/:id/contracts/:contractId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: VendorContractUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  // validateContractFields cuma lihat field yg dikirim — PATCH parsial (mis.
  // cuma start_date) lolos validasi start<end walau hasil merge dgn baris
  // lama jadi end<start (BUG-03). Validasi thd nilai HASIL merge, bukan body
  // mentah; field lain (mis. value) sengaja tetap dari body apa adanya, tak
  // ikut di-merge — di luar scope BUG-03.
  const existing = await getVendorContract(c.req.param("id"), c.req.param("contractId"));
  if (!existing) return c.json({ error: "tidak ditemukan" }, 404);
  const fieldErr = validateContractFields({
    ...body,
    start_date: body.start_date ?? existing.start_date,
    end_date: body.end_date !== undefined ? body.end_date : existing.end_date,
  });
  if (fieldErr) return c.json({ error: fieldErr }, 400);
  const row = await updateVendorContract(c.req.param("id"), c.req.param("contractId"), body);
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/vendor-management/:id/contracts/:contractId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deleteVendorContract(c.req.param("id"), c.req.param("contractId"));
  return c.json(r, r.deleted ? 200 : 404);
});

// F141 — GA Reporting & Analytics Dashboard (konsolidasi F49 ATK+F54 Materai,
// F50 Kendaraan, F51 Dana Ops, F52 IT Asset, F53 Stiker Aset). Gate role
// HOD/admin ada di layer web BFF (requireHodOrAdmin), bukan di sini — konsisten
// pola admin-gate-di-web project ini.
app.get("/ga-reporting/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const { from, to } = gaReportingRange(c.req.query("from"), c.req.query("to"));
  return c.json(await gaReportingSummary(from, to));
});

app.post("/ga-assets/:id/assign", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { user_id?: string; pic_name?: string; department?: string; assigned_date?: string; notes?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await assignAsset(c.req.param("id"), body);
  return c.json(r, "error" in r ? 400 : 200);
});

app.post("/ga-assets/:id/return", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { assignment_id?: string; user_id?: string; returned_date?: string; notes?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await returnAsset(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ga-assets/:id/transfer", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { to_user_id?: string; to_pic_name?: string; to_location?: string; reason?: string; created_by?: string; transfer_date?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await transferAsset(c.req.param("id"), body);
  return c.json(r, "error" in r ? 400 : 200);
});

app.get("/ga-assets/:id/history", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await getAssetHistory(c.req.param("id"));
  return c.json({ count: rows.length, history: rows });
});

// Relokasi aset GA (13 Okt 2026) — multipart: `file` = berita acara bertanda
// tangan (WAJIB, pdf/jpg/png/webp ≤10MB) + `to_location` + PIC (keep_pic=true,
// atau to_user_id/to_pic_name) + relocation_date/reason. created_by(_name)
// diisi BFF dari sesi. File ditulis dulu ke GA_UPLOAD_ROOT; kalau repo
// menolak, file-nya dihapus lagi supaya tak ada berkas yatim.
app.post("/ga-assets/:id/relocate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const id = c.req.param("id");
  let body: Record<string, unknown>;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: "invalid multipart body" }, 400);
  }
  const str = (k: string): string | null => (typeof body[k] === "string" && (body[k] as string).trim() ? (body[k] as string).trim() : null);
  const file = body.file;
  if (!(file instanceof File) || file.size === 0) return c.json({ error: "berita acara bertanda tangan wajib diunggah" }, 400);
  const ext = GA_UPLOAD_MIME_EXT[file.type];
  if (!ext) return c.json({ error: `tipe file "${file.type}" tak didukung (pdf/jpg/png/webp)` }, 400);
  if (file.size > 10 * 1024 * 1024) return c.json({ error: "file maksimal 10MB" }, 400);
  if (!str("to_location")) return c.json({ error: "lokasi tujuan wajib diisi" }, 400);
  const tgl = str("relocation_date");
  if (tgl && !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) return c.json({ error: "relocation_date harus YYYY-MM-DD" }, 400);
  if (!(await getGaAsset(id))) return c.json({ error: "aset tidak ditemukan" }, 404);

  await mkdir(GA_UPLOAD_ROOT, { recursive: true });
  const abs = resolve(GA_UPLOAD_ROOT, `${id}-berita-acara-${Date.now()}.${ext}`);
  await writeFile(abs, Buffer.from(await file.arrayBuffer()));
  try {
    const r = await relocateAsset(id, {
      to_location: str("to_location")!,
      keep_pic: str("keep_pic") === "true",
      to_user_id: str("to_user_id"),
      to_pic_name: str("to_pic_name"),
      relocation_date: tgl,
      reason: str("reason"),
      created_by: str("created_by"),
      created_by_name: str("created_by_name"),
      ba: { path: abs, file_name: file.name || null, mime: file.type, size: file.size },
    });
    if (!("relocation" in r)) {
      await unlink(abs).catch(() => {});
      return c.json(r, 400);
    }
    return c.json(r.relocation, 201);
  } catch (e) {
    await unlink(abs).catch(() => {});
    throw e;
  }
});

app.get("/ga-asset-relocations", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listRelocations({
    assetId: c.req.query("asset_id") || undefined,
    from: c.req.query("from") || undefined,
    to: c.req.query("to") || undefined,
  });
  return c.json({ count: rows.length, relocations: rows });
});

// ── F13 PO Tracker + Sistem Barang Masuk (Purchasing) ──
// Paginasi + filter + urut di SQL (?limit&offset&status&q&sort&dir&vendor_id&
// cabang). `total_rows` dipisah dari `count` supaya UI bisa membedakan "yang
// dikirim" dari "yang cocok filter"; bentuk mengikuti /stock/branch & /visits.
app.get("/purchase-orders", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const q = c.req.query();
  const { rows, total, limit, offset } = await listPurchaseOrders({
    vendorId: q.vendor_id || undefined,
    cabang: q.cabang || undefined,
    q: q.q || undefined,
    status: q.status || undefined,
    // Nama kolom urut divalidasi di sini — tak pernah masuk SQL mentah.
    sort: isPurchaseOrderSort(q.sort) ? q.sort : undefined,
    dir: q.dir === "asc" ? "asc" : "desc",
    limit: q.limit ? Number(q.limit) : undefined,
    offset: q.offset ? Number(q.offset) : undefined,
  });
  return c.json({ count: rows.length, total_rows: total, limit, offset, rows });
});

// Hitungan kartu KPI (per-status + telat), diagregasi di SQL atas SELURUH PO.
// Didaftarkan SEBELUM /purchase-orders/:id biar rute literal menang.
app.get("/purchase-orders/summary", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await purchaseOrderSummary());
});

// Status cermin PO Accurate utk header halaman PO Tracker. Didaftarkan SEBELUM
// /purchase-orders/:id biar rute literal menang.
app.get("/purchase-orders/sync-status", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({
    configured: accurateConfigured(),
    running: purchaseOrderSyncBusy(),
    ...(await purchaseOrderSyncState()),
  });
});

// F13 (205) — PO dibuat di Accurate; WRG-OS hanya menyalinnya. Input manual
// ditutup supaya tak ada dua versi PO yang sama (keputusan user 12 Okt 2026).
app.post("/purchase-orders", (c) =>
  c.json({ error: "PO dibuat di Accurate — WRG-OS menyalinnya otomatis (sinkron berkala)." }, 409),
);

app.get("/purchase-orders/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getPurchaseOrder(c.req.param("id"));
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.patch("/purchase-orders/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PurchaseOrderUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  try {
    const row = await updatePurchaseOrder(c.req.param("id"), body);
    return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.delete("/purchase-orders/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = await deletePurchaseOrder(c.req.param("id"));
    return c.json(r, r.deleted ? 200 : 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.post("/purchase-orders/:id/items", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PurchaseOrderItemInput;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.item_desc?.trim()) return c.json({ error: "item_desc wajib" }, 400);
  if (!(Number(body.qty_ordered) > 0)) return c.json({ error: "qty_ordered harus > 0" }, 400);
  try {
    const row = await addPurchaseOrderItem(c.req.param("id"), body);
    return row ? c.json(row, 201) : c.json({ error: "PO tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.patch("/purchase-orders/:id/items/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PurchaseOrderItemUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.qty_ordered !== undefined && !(Number(body.qty_ordered) > 0)) {
    return c.json({ error: "qty_ordered harus > 0" }, 400);
  }
  try {
    const row = await updatePurchaseOrderItem(c.req.param("id"), c.req.param("itemId"), body);
    return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.delete("/purchase-orders/:id/items/:itemId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = await deletePurchaseOrderItem(c.req.param("id"), c.req.param("itemId"));
    return c.json(r, r.deleted ? 200 : 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.get("/purchase-orders/:id/items/:itemId/receipts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listPurchaseOrderReceipts(c.req.param("itemId"));
  return c.json({ count: rows.length, rows });
});

app.post("/purchase-orders/:id/items/:itemId/receipts", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PurchaseOrderReceiptInput;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!(Number(body.qty_received) > 0)) return c.json({ error: "qty_received harus > 0" }, 400);
  try {
    const row = await addPurchaseOrderReceipt(c.req.param("id"), c.req.param("itemId"), body);
    return row ? c.json(row, 201) : c.json({ error: "barang PO tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 400 | 409);
    throw e;
  }
});

// F35 — putuskan approve/reject 1 baris approval (hod_business/hod_finance/
// direktur). decided_by dipercaya dari BFF (identitas & gating di layer WEB,
// pola sama created_by di POST /purchase-orders — lihat CLAUDE.md gotcha
// "Admin-gate di layer WEB, bukan di api"). Sequencing Tier 1→Tier 2 &
// idempotensi ditegakkan di repo (business-rule, bukan identity check).

app.patch("/purchase-orders/:id/items/:itemId/receipts/:receiptId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: PurchaseOrderReceiptUpdate;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.qty_received !== undefined && !(Number(body.qty_received) > 0)) {
    return c.json({ error: "qty_received harus > 0" }, 400);
  }
  try {
    const row = await updatePurchaseOrderReceipt(c.req.param("itemId"), c.req.param("receiptId"), body);
    return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.delete("/purchase-orders/:id/items/:itemId/receipts/:receiptId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deletePurchaseOrderReceipt(c.req.param("itemId"), c.req.param("receiptId"));
  return c.json(r, r.deleted ? 200 : 404);
});

app.get("/ga-vendors", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await gaMaintenanceListVendors(c.req.query("all") !== "true");
  return c.json({ count: rows.length, vendors: rows });
});

app.post("/ga-vendors", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { nama?: string; category?: string; contact_person?: string; phone?: string; contract_end?: string; notes?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.nama) return c.json({ error: "nama wajib diisi" }, 400);
  const r = await gaMaintenanceCreateVendor({ nama: body.nama, category: body.category, contact_person: body.contact_person, phone: body.phone, contract_end: body.contract_end, notes: body.notes });
  return c.json(r, "error" in r ? 400 : 201);
});

app.patch("/ga-vendors/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.status != null && !["active", "inactive"].includes(body.status as string)) {
    return c.json({ error: "status harus 'active' atau 'inactive'" }, 400);
  }
  const r = await gaMaintenanceUpdateVendor(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

// Validasi enum/range di route SEBELUM hit DB — tanpa ini nilai di luar CHECK
// constraint (089_ga_maintenance_tracker.sql) bocor jadi HTTP 500 + nama
// constraint Postgres mentah (app.onError gak reformat). Sama pola temuan
// F132/F53.
function validateGaMaintenance(body: { maint_type?: unknown; recur_months?: unknown }): string | null {
  if (body.maint_type != null && !["preventive", "repair"].includes(body.maint_type as string)) {
    return "maint_type harus 'preventive' atau 'repair'";
  }
  if (body.recur_months != null) {
    const n = Number(body.recur_months);
    if (!Number.isInteger(n) || n < 0 || n > 60) return "recur_months harus bilangan bulat 0-60";
  }
  return null;
}

app.get("/ga-maintenance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await gaMaintenanceListSchedules({
    assetId: c.req.query("asset_id") || undefined,
    status: c.req.query("status") || undefined,
    vendorId: c.req.query("vendor_id") || undefined,
  });
  return c.json({ count: rows.length, schedules: rows });
});

app.get("/ga-maintenance/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getSchedule(c.req.param("id"));
  if (!row) return c.json({ error: "jadwal tidak ditemukan" }, 404);
  return c.json(row);
});

app.post("/ga-maintenance", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { asset_id?: string; maint_type?: string; due_date?: string; cost_budget?: number; vendor_id?: string; recur_months?: number; notes?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.asset_id) return c.json({ error: "asset_id wajib diisi" }, 400);
  const enumError1 = validateGaMaintenance(body);
  if (enumError1) return c.json({ error: enumError1 }, 400);
  const r = await gaMaintenanceCreateSchedule(body as Parameters<typeof gaMaintenanceCreateSchedule>[0]);
  return c.json(r, "error" in r ? 400 : 201);
});

app.patch("/ga-maintenance/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const enumError2 = validateGaMaintenance(body);
  if (enumError2) return c.json({ error: enumError2 }, 400);
  const r = await updateSchedule(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ga-maintenance/:id/start", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await startSchedule(c.req.param("id"));
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ga-maintenance/:id/complete", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // actor_* diisi BFF dari sesi (pengaju approval Finance bila biaya > ambang).
  let body: { cost_actual?: number; notes?: string; actor_user_id?: string | null; actor_name?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await completeSchedule(c.req.param("id"), body);
  return c.json(r, "error" in r ? 400 : 200);
});

app.post("/ga-maintenance/:id/approve", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { approved_by?: string; legacy_allowed?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.approved_by) return c.json({ error: "approved_by wajib diisi" }, 400);
  const r = await approveSchedule(c.req.param("id"), { approved_by: body.approved_by, legacy_allowed: body.legacy_allowed === true });
  return c.json(r, "error" in r ? 400 : 200);
});

app.post("/ga-maintenance/:id/cancel", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { notes?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await cancelSchedule(c.req.param("id"), body.notes);
  return c.json(r, r.ok ? 200 : 400);
});

// ── F13 PO Tracker + Sistem Barang Masuk (Purchasing) ──
app.patch("/purchase-orders/:id/approvals/:role", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const role = c.req.param("role");
  if (role !== "hod_business" && role !== "hod_finance" && role !== "direktur") {
    return c.json({ error: "role tidak valid (hod_business/hod_finance/direktur)" }, 400);
  }
  let body: { decision?: string; decided_by?: string | null; note?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.decision !== "approve" && body.decision !== "reject") {
    return c.json({ error: "decision wajib (approve/reject)" }, 400);
  }
  try {
    const result = await decidePurchaseOrderApproval(
      c.req.param("id"),
      role as ApproverRole,
      body.decision,
      body.decided_by ?? null,
      body.note ?? null,
    );
    return c.json(result);
  } catch (e) {
    if (e instanceof PurchaseOrderError) return c.json({ error: e.message }, e.status as 400 | 404 | 409);
    throw e;
  }
});

// ── Instalasi Alat Lifecycle (F22, AFTERSALES) — checklist 5 langkah sekuensial:
// PO control → SJ → Teknisi assign → Training done → BAST. ──
app.get("/teknisi-capacity", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const teknisi = await listTeknisiCapacity();
  return c.json({ count: teknisi.length, teknisi });
});

app.patch("/teknisi-capacity/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  // Roster dari master_user (246): di sini cuma kapasitas yang bisa diubah.
  let body: { max_concurrent_jobs?: number; nama?: unknown; wa_number?: unknown; wilayah?: unknown; aktif?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateTeknisiCapacity(c.req.param("id"), body);
  return c.json(r, "ok" in r && r.ok === false ? 400 : 200);
});

app.get("/readiness-board", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const board = await getReadinessBoard();
  return c.json({ count: board.length, board });
});

app.post("/install-schedule", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { installation_unit_id?: string; teknisi_id?: string; scheduled_date?: string; note?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.installation_unit_id || !body.scheduled_date) {
    return c.json({ error: "installation_unit_id + scheduled_date wajib" }, 400);
  }
  const r = await createInstallSchedule({
    installation_unit_id: body.installation_unit_id,
    teknisi_id: body.teknisi_id,
    scheduled_date: body.scheduled_date,
    note: body.note,
  });
  return c.json(r, "ok" in r && r.ok === false ? 400 : 201);
});

app.get("/install-schedule", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listInstallSchedule(c.req.query("status") || undefined);
  return c.json({ count: rows.length, rows });
});

app.post("/install-schedule/:id/done", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await updateScheduleStatus(c.req.param("id"), "done");
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/install-schedule/:id/cancel", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await updateScheduleStatus(c.req.param("id"), "cancelled");
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/teknisi-reports", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { teknisi_id?: string; report_type?: string; body?: string; installation_unit_id?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.report_type || !body.body?.trim()) return c.json({ error: "report_type + body wajib" }, 400);
  if (!["install", "servis", "training", "kalibrasi"].includes(body.report_type)) {
    return c.json({ error: "report_type harus install|servis|training|kalibrasi" }, 400);
  }
  // Kolomnya uuid — id kosong/ngawur bikin Postgres melempar 22P02 mentah
  // (bukan crash, tapi pesannya beda dgn pre-check serupa di F22 assign-teknisi).
  // Disaring dulu supaya pesannya konsisten & bisa dibaca orang (QA 2026-09-07).
  const teknisiId = body.teknisi_id?.trim() || null;
  if (teknisiId && !/^[0-9a-f-]{36}$/i.test(teknisiId)) {
    return c.json({ error: "teknisi_id bukan uuid yang sah — pilih dari daftar, jangan diketik" }, 400);
  }
  const r = await createTeknisiReport({
    teknisi_id: teknisiId,
    report_type: body.report_type,
    body: body.body,
    source: "manual",
    installation_unit_id: body.installation_unit_id,
  });
  return c.json(r, 201);
});

app.get("/teknisi-reports", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listTeknisiReports(c.req.query("report_type") || undefined);
  return c.json({ count: rows.length, rows });
});

// ── Kinerja Teknisi (Aftersales, keputusan user 16 Nov 2026) — jadwal per teknisi + Plan & Report
// (durasi, SLA tiket vs ETA, kepatuhan). Cakupan ditegakkan di repo dari x-user-id: admin/direktur/
// superuser/izin `kinerja-teknisi-semua` → semua; selain itu hanya teknisi yang tertaut ke akunnya.
// BFF (/api/kinerja-teknisi/*) menggerbang menu `kinerja-teknisi`. ──
const kinerjaErr = (c: { json: (b: unknown, s?: number) => Response }, e: unknown) => {
  if (e instanceof KinerjaError) return c.json({ error: e.message }, e.status);
  throw e;
};
app.get("/kinerja-teknisi/teknisi", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const cak = await cakupanKinerja(c.req.header("x-user-id"));
  return c.json({ semua: cak.semua, rows: await daftarTeknisi(cak) });
});
app.get("/kinerja-teknisi/jadwal", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = bacaRentang(c.req.query("dari"), c.req.query("sampai"), hariIniWib());
    const cak = await cakupanKinerja(c.req.header("x-user-id"));
    const rows = await jadwalTeknisi(cak, { teknisi: c.req.query("teknisi"), ...r });
    return c.json({ semua: cak.semua, ...r, rows });
  } catch (e) { return kinerjaErr(c, e); }
});
app.get("/kinerja-teknisi/kerja", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const r = bacaRentang(c.req.query("dari"), c.req.query("sampai"), hariIniWib());
    const cak = await cakupanKinerja(c.req.header("x-user-id"));
    const rows = await kerjaTeknisi(cak, { teknisi: c.req.query("teknisi"), ...r });
    return c.json({ semua: cak.semua, ...r, rows, ringkasan: ringkasKerja(rows) });
  } catch (e) { return kinerjaErr(c, e); }
});

// ── F176 Riwayat Alat (Aftersales, keputusan user 17 Nov 2026) — riwayat PM/servis per alat (SN), lintas
// faskes. Semua pemegang menu melihat semua alat; BFF (/api/riwayat-alat) menggerbang menu `riwayat-alat`. ──
app.get("/riwayat-alat/alat", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await daftarAlat();
  return c.json({ count: rows.length, rows });
});
// 336: satu foto laporan teknisi per id (bukan path) — BFF menggerbang menu riwayat-alat; path dari DB tetap
// divalidasi di bawah MEDIA_ROOT (anti traversal), jadi izin ini tak membuka foto WA lain.
app.get("/riwayat-alat/foto/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const p = await pathFotoTeknisi(Number(c.req.param("id")));
  if (!p) return c.json({ error: "foto tidak ditemukan" }, 404);
  const abs = resolve(p);
  if (!isInsideRoot(abs, MEDIA_ROOT)) return c.json({ error: "berkas di luar root media" }, 403);
  try {
    const buf = await readFile(abs);
    const ext = abs.split(".").pop()?.toLowerCase() ?? "";
    return c.body(buf, 200, { "content-type": MIME[ext] ?? "application/octet-stream", "cache-control": "private, max-age=86400" });
  } catch {
    return c.json({ error: "file tak ditemukan" }, 404);
  }
});
// Alat siap pasang (idle): aset KSO Accurate yang belum terpasang di customer (18 Nov 2026).
app.get("/riwayat-alat/idle", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await daftarAlatIdle();
  return c.json({ count: rows.length, rows });
});
app.get("/riwayat-alat/alat/:kunci", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    return c.json(await detailAlat(bacaKunci(c.req.param("kunci"))));
  } catch (e) {
    if (e instanceof RiwayatAlatError) return c.json({ error: e.message }, e.status);
    throw e;
  }
});

// ── F139 GA Helpdesk Ticket System (Ticketing Kendala Operasional) ──────
app.get("/ga-ticket-categories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const activeOnly = c.req.query("active") === "true";
  const categories = await listGaTicketCategories(activeOnly);
  return c.json({ count: categories.length, categories });
});

// Validasi enum/range di route SEBELUM hit DB — tanpa ini nilai di luar CHECK
// constraint (092_ga_helpdesk_ticket_system.sql) bocor jadi HTTP 500 + nama
// constraint Postgres mentah (app.onError gak reformat). Sama pola temuan
// F132/F53/F137.
const GA_TICKET_PRIORITIES = ["low", "medium", "high", "critical"];
// DB CHECK (migrasi 092) cuma > 0, tak ada batas atas — SLA kategori tiket
// helpdesk realistisnya tak mungkin lebih dari 30 hari (720 jam). Pola sama
// F24 interval_bulan / F8 max_concurrent_jobs (sapuan 2026-09-07).
function validateGaTicketSlaHours(hours: unknown): string | null {
  if (hours == null) return null;
  const n = Number(hours);
  return Number.isFinite(n) && n > 0 && n <= 720 ? null : "sla_hours harus angka 1-720 (maks 30 hari)";
}

app.post("/ga-ticket-categories", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { code?: string; nama?: string; icon?: string; default_sla_hours?: number; default_priority?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.code?.trim() || !body.nama?.trim()) return c.json({ error: "code & nama wajib" }, 400);
  if (body.default_priority != null && !GA_TICKET_PRIORITIES.includes(body.default_priority)) {
    return c.json({ error: `default_priority harus salah satu dari: ${GA_TICKET_PRIORITIES.join(", ")}` }, 400);
  }
  const slaError = validateGaTicketSlaHours(body.default_sla_hours);
  if (slaError) return c.json({ error: slaError }, 400);
  const r = await createGaTicketCategory({
    code: body.code, nama: body.nama, icon: body.icon ?? null,
    default_sla_hours: body.default_sla_hours, default_priority: body.default_priority,
  });
  return c.json(r, "ok" in r && r.ok === false ? 400 : 201);
});

app.patch("/ga-ticket-categories/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { nama?: string; icon?: string | null; default_sla_hours?: number; default_priority?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.default_priority != null && !GA_TICKET_PRIORITIES.includes(body.default_priority)) {
    return c.json({ error: `default_priority harus salah satu dari: ${GA_TICKET_PRIORITIES.join(", ")}` }, 400);
  }
  const slaError = validateGaTicketSlaHours(body.default_sla_hours);
  if (slaError) return c.json({ error: slaError }, 400);
  const r = await updateGaTicketCategory(c.req.param("id"), body);
  return c.json(r, "ok" in r && r.ok === false ? 400 : 200);
});

app.patch("/ga-ticket-categories/:id/deactivate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await deactivateGaTicketCategory(c.req.param("id"));
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/ga-tickets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") || undefined;
  const overdue = c.req.query("overdue") === "1";
  const asset_id = c.req.query("asset_id") || undefined;
  const tickets = await listGaTickets({ status, overdue, asset_id });
  return c.json({ count: tickets.length, tickets });
});

app.get("/ga-tickets/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const t = await getGaTicket(c.req.param("id"));
  if (!t) return c.json({ error: "tiket tidak ditemukan" }, 404);
  return c.json(t);
});

app.post("/ga-tickets", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    title?: string; description?: string; category_id?: string; priority?: string;
    reporter_user_id?: string; reporter_name_override?: string; location?: string; sla_hours_override?: number;
    asset_id?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.title?.trim() || !body.category_id) return c.json({ error: "title & category_id wajib" }, 400);
  if (body.priority != null && !GA_TICKET_PRIORITIES.includes(body.priority)) {
    return c.json({ error: `priority harus salah satu dari: ${GA_TICKET_PRIORITIES.join(", ")}` }, 400);
  }
  const slaError2 = validateGaTicketSlaHours(body.sla_hours_override);
  if (slaError2) return c.json({ error: slaError2 }, 400);
  const r = await createGaTicket({
    title: body.title, description: body.description ?? null, category_id: body.category_id,
    priority: body.priority ?? null, reporter_user_id: body.reporter_user_id ?? null,
    reporter_name_override: body.reporter_name_override ?? null, location: body.location ?? null,
    sla_hours_override: body.sla_hours_override ?? null, asset_id: body.asset_id || null,
  });
  return c.json(r, "ok" in r && r.ok === false ? 400 : 201);
});

app.patch("/ga-tickets/:id/assign", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { assignee_user_id?: string; assignee_name_override?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await assignGaTicket(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ga-tickets/:id/transition", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { to?: string; changed_by_user_id?: string; note?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.to) return c.json({ error: "to (status tujuan) wajib" }, 400);
  const r = await transitionGaTicket(c.req.param("id"), body.to, {
    changed_by_user_id: body.changed_by_user_id ?? null, note: body.note ?? null,
  });
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/ga-tickets/:id/rate", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { rating?: number; comment?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (typeof body.rating !== "number") return c.json({ error: "rating (1-5) wajib" }, 400);
  const r = await rateGaTicket(c.req.param("id"), body.rating, body.comment ?? null);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/ga-tickets/:id/timeline", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const timeline = await getGaTicketTimeline(c.req.param("id"));
  return c.json({ count: timeline.length, timeline });
});

app.post("/ga-tickets/:id/comments", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { comment?: string; is_internal?: boolean; created_by_user_id?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.comment?.trim()) return c.json({ error: "comment wajib" }, 400);
  const r = await addGaTicketComment(c.req.param("id"), {
    comment: body.comment, is_internal: body.is_internal ?? false, created_by_user_id: body.created_by_user_id ?? null,
  });
  return c.json(r, "ok" in r && r.ok === false ? 400 : 201);
});

// Trigger manual (testing tanpa nunggu cron) — pola sama F45 previsit/run.
app.post("/ga-tickets/overdue-alert/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await runGaHelpdeskOverdueAlert();
  return c.json(r);
});

// ── Aduan GA dari WhatsApp → Helpdesk (repo/ga-aduan-wa.ts, migrasi 324) ──
// updated_by dipercaya dari BFF (actorName sesi), pola F60 di bawah.
app.get("/ga-aduan-wa", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const [config, statistik] = await Promise.all([getGaAduanConfig(), getGaAduanStatistik()]);
  return c.json({ config, statistik });
});

app.put("/ga-aduan-wa/config", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { staf_ga_names?: unknown; updated_by?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(body.staf_ga_names) || !body.staf_ga_names.every((n) => typeof n === "string")) {
    return c.json({ error: "staf_ga_names harus array teks" }, 400);
  }
  return c.json(await setGaAduanStaf(body.staf_ga_names as string[], body.updated_by ?? null));
});

// Trigger manual (backfill / uji tanpa nunggu cron). ?dry_run=1 = putusan LLM
// dihitung tapi tak ada yang ditulis.
app.post("/ga-aduan-wa/run", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await runGaAduanScan({ dryRun: c.req.query("dry_run") === "1" }));
});

// ── F60 Komite Audit Findings Tracker ──
// created_by/requested_by/decided_by dipercaya dari BFF (identitas & gating
// izin grup di layer WEB, pola sama F138) — apps/api menegakkan business-rule
// (sequencing tahap, keanggotaan grup SAAT decide) bukan identity check.
app.get("/audit-findings/chain-config", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json({ config: await listAuditFindingChainConfig() });
});

app.put("/audit-findings/chain-config/:urutan", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { accessGroupId?: number | null; enabled?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateAuditFindingChainConfigStep(Number(c.req.param("urutan")), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/audit-findings", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") || undefined;
  const overdue = c.req.query("overdue") === "1";
  const r = await listAuditFindings({ status, overdue });
  return c.json({ count: r.findings.length, total_rows: r.total_rows, limit: r.limit, findings: r.findings });
});

app.get("/audit-findings/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const f = await getAuditFinding(c.req.param("id"));
  if (!f) return c.json({ error: "finding tidak ditemukan" }, 404);
  const activeRequest = await getActiveAuditFindingApprovalRequest(c.req.param("id"));
  return c.json({ finding: f, activeRequest });
});

app.post("/audit-findings", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    title?: string; description?: string; source?: string; unit_terdampak?: string;
    control_linkage?: string; due_date?: string; created_by?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.title?.trim()) return c.json({ error: "title wajib" }, 400);
  const r = await createAuditFinding({
    title: body.title, description: body.description ?? null, source: body.source ?? null,
    unit_terdampak: body.unit_terdampak ?? null, control_linkage: body.control_linkage ?? null,
    due_date: body.due_date ?? null, created_by: body.created_by ?? null,
  });
  return c.json(r, "ok" in r && r.ok === false ? 400 : 201);
});

app.patch("/audit-findings/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    title?: string; description?: string | null; source?: string | null; unit_terdampak?: string | null;
    control_linkage?: string | null; due_date?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const r = await updateAuditFinding(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/audit-findings/:id/start", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await startAuditFinding(c.req.param("id"));
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/audit-findings/:id/request-closure", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { requested_by?: string | null } = {};
  try { body = await c.req.json(); } catch { /* opsional */ }
  const r = await requestAuditFindingClosure(c.req.param("id"), body.requested_by ?? null);
  return c.json(r, r.ok ? 201 : 400);
});

app.get("/audit-findings/approval-requests/:requestId", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await getAuditFindingApprovalRequest(c.req.param("requestId"));
  if (!r) return c.json({ error: "request tidak ditemukan" }, 404);
  return c.json(r);
});

app.post("/audit-findings/approval-requests/:requestId/notify", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const r = await notifyAuditFindingCurrentStep(c.req.param("requestId"));
  return c.json(r, r.ok ? 200 : 400);
});

app.post("/audit-findings/approval-requests/:requestId/decide", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { action?: "approve" | "reject"; decider_user_id?: string; note?: string | null; urutan?: number | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.action !== "approve" && body.action !== "reject") return c.json({ error: "action wajib (approve/reject)" }, 400);
  if (!body.decider_user_id) return c.json({ error: "decider_user_id wajib" }, 400);
  const r = await decideAuditFindingStep({
    requestId: c.req.param("requestId"), action: body.action, deciderUserId: body.decider_user_id, note: body.note ?? null,
    expectedUrutan: body.urutan ?? null,
  });
  return c.json(r, r.ok ? 200 : 400);
});

// ── F138 Operational Fund Request + Multi-Step Approval Workflow ──
// requester_name/requester_email & decided_by dipercaya dari BFF (identitas &
// gating di layer WEB, pola sama created_by di POST /purchase-orders — lihat
// CLAUDE.md gotcha "Admin-gate di layer WEB, bukan di api"). Sequencing
// HOD->Direktur & idempotensi ditegakkan di repo (business-rule, bukan
// identity check).
app.get("/fund-requests/hod-options", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  return c.json(await listActiveHods());
});

app.get("/fund-requests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const status = c.req.query("status") as FundRequestStatus | undefined;
  const cabang = c.req.query("cabang") ?? undefined;
  const requesterEmail = c.req.query("requester_email") ?? undefined;
  return c.json(await listFundRequests({ status, cabang, requesterEmail }));
});

app.post("/fund-requests", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: {
    requester_name?: string; requester_email?: string; purpose?: string; amount_requested?: number;
    cabang?: string | null; request_date?: string; hod_approver_key?: string; notes?: string | null;
    requester_user_id?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.requester_name || !body.requester_email || !body.purpose || !body.hod_approver_key) {
    return c.json({ error: "requester_name, requester_email, purpose, hod_approver_key wajib" }, 400);
  }
  if (!(Number(body.amount_requested) > 0)) return c.json({ error: "amount_requested harus > 0" }, 400);
  try {
    const created = await createFundRequest({
      requester_name: body.requester_name,
      requester_email: body.requester_email,
      purpose: body.purpose,
      amount_requested: Number(body.amount_requested),
      cabang: body.cabang ?? null,
      request_date: body.request_date,
      hod_approver_key: body.hod_approver_key,
      notes: body.notes ?? null,
      requester_user_id: body.requester_user_id ?? null,
    });
    return c.json(created, 201);
  } catch (e) {
    if (e instanceof FundRequestError) return c.json({ error: e.message }, e.status as 400 | 404 | 409);
    throw e;
  }
});

app.get("/fund-requests/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const row = await getFundRequest(c.req.param("id"), { viewerUserId: c.req.query("viewer_user_id") || null });
  return row ? c.json(row) : c.json({ error: "tidak ditemukan" }, 404);
});

app.delete("/fund-requests/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  try {
    const result = await deleteFundRequest(c.req.param("id"), c.req.query("oleh") || null);
    return c.json(result, result.deleted ? 200 : 404);
  } catch (e) {
    if (e instanceof FundRequestError) return c.json({ error: e.message }, e.status as 409);
    throw e;
  }
});

app.patch("/fund-requests/:id/approvals/:role", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const role = c.req.param("role");
  if (role !== "hod" && role !== "direktur") {
    return c.json({ error: "role tidak valid (hod/direktur)" }, 400);
  }
  let body: { decision?: string; decided_by?: string | null; note?: string | null; user_id?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.decision !== "approve" && body.decision !== "reject") {
    return c.json({ error: "decision wajib (approve/reject)" }, 400);
  }
  try {
    // Pengajuan di mesin F11 (migrasi 248): wewenang dicek engine dari akun
    // sesi (user_id). Jalur lama di bawah hanya untuk pengajuan pra-248.
    if (body.user_id) {
      const viaEngine = await decideFundRequestViaEngine(
        c.req.param("id"),
        role as FundRequestApproverRole,
        body.decision,
        body.user_id,
        body.note ?? null,
      );
      return c.json(viaEngine);
    }
    const result = await decideFundRequestApproval(
      c.req.param("id"),
      role as FundRequestApproverRole,
      body.decision,
      body.decided_by ?? null,
      body.note ?? null,
    );
    return c.json(result);
  } catch (e) {
    if (e instanceof FundRequestError) return c.json({ error: e.message }, e.status as 400 | 404 | 409);
    throw e;
  }
});

// ── F53 Stiker Aset & Asset Tagging Audit ───────────────────────────────────
app.get("/asset-tags", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAssetTags(c.req.query("all") !== "true");
  return c.json({ count: rows.length, assets: rows });
});

app.post("/asset-tags", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { kode?: string; nama?: string; jenis_kepemilikan?: "aset" | "inventaris"; kategori?: string; lokasi_cabang?: string; letak?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.kode || !body.nama) return c.json({ error: "kode & nama wajib diisi" }, 400);
  if (body.jenis_kepemilikan != null && !["aset", "inventaris"].includes(body.jenis_kepemilikan)) {
    return c.json({ error: "jenis_kepemilikan harus 'aset' atau 'inventaris'" }, 400);
  }
  const r = await createAssetTag({
    kode: body.kode,
    nama: body.nama,
    jenis_kepemilikan: body.jenis_kepemilikan,
    kategori: body.kategori,
    lokasi_cabang: body.lokasi_cabang,
    letak: body.letak,
  });
  return c.json(r, "error" in r ? 400 : 201);
});

app.patch("/asset-tags/:id", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { nama?: string; jenis_kepemilikan?: "aset" | "inventaris"; kategori?: string; lokasi_cabang?: string; letak?: string; active?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (body.jenis_kepemilikan != null && !["aset", "inventaris"].includes(body.jenis_kepemilikan)) {
    return c.json({ error: "jenis_kepemilikan harus 'aset' atau 'inventaris'" }, 400);
  }
  const r = await updateAssetTag(c.req.param("id"), body);
  return c.json(r, r.ok ? 200 : 400);
});

app.get("/asset-tags/:id/audit", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  const rows = await listAuditLog(c.req.param("id"));
  return c.json({ count: rows.length, logs: rows });
});

app.post("/asset-tags/:id/audit", async (c) => {
  if (!isDbEnabled()) return c.json({ error: "DATABASE_URL off" }, 503);
  let body: { audited_by?: string; found?: boolean; note?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  if (!body.audited_by || typeof body.found !== "boolean") {
    return c.json({ error: "audited_by & found (boolean) wajib diisi" }, 400);
  }
  const r = await recordAudit(c.req.param("id"), { audited_by: body.audited_by, found: body.found, note: body.note });
  return c.json(r, "error" in r ? 400 : 201);
});

// ── F37 Cross-Branch Stock Visibility — stok per gudang + korelasi ke total ──
// Fungsi KEDUA di menu /inventory (fungsi pertama = cek stok agregat, lihat
// GET /accurate/items di atas). Read-only: data masuk lewat importer
// scripts/db/import_stock_branch.py, bukan lewat endpoint ini.

const port = Number(process.env.PORT ?? 4000);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`wrg-api listening on http://localhost:${info.port}`);
  startScheduler();
});
