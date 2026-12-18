// F178 — tab "Disiplin AM" di Resume Plan & Report. Kunci SENDIRI karena menu
// induknya (`dashboard`) juga terbuka untuk grup AM, sedangkan rekap disiplin
// (nama + nilai Kritis) tidak untuk diedarkan ke AM. Tanpa gate lama: fitur baru
// tertutup sampai grupnya dicentang di Akses Grup; admin/superuser lolos
// (canOrLegacy). Ditegakkan di server oleh BFF /api/report/disiplin-am.

import { canOrLegacy } from "./perms";
import type { AccessUser } from "./pricelist-access";

export const FITUR_DISIPLIN_AM = { key: "disiplin-am", name: "Resume Plan & Report — tab Disiplin AM (HRD)" };

export function canViewDisiplinAm(u?: AccessUser | null): boolean {
  return canOrLegacy(u, FITUR_DISIPLIN_AM.key, false);
}
