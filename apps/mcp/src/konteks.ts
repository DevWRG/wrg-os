import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Akses baca dokumen konteks — cakupan sama dengan `konteks` di ~/bin/wrg-ro-gate:
//   konteks/…   → ~/wrg-konteks (memory + handbook; rahasia sudah disaring rsync)
//   repo/CLAUDE.md, repo/docs/… → checkout prod wrg-os (repo publik)
// Path dari klien selalu virtual; realpath wajib tetap di dalam akar (anti ../ & symlink).

const MAX_READ = 200_000;
const TEXT_EXT = /\.(md|txt|json|ya?ml|csv|sql|ts|tsx|js|mjs|cjs|py|sh|html|toml)$/i;

export interface Root {
  name: string;
  dir: string;
  /** Sub-path (relatif terhadap dir) yang boleh dibaca. Kosong = semua. */
  allow: string[];
}

export function makeRoots(konteksDir: string, repoDir: string): Root[] {
  return [
    { name: "konteks", dir: konteksDir, allow: [] },
    { name: "repo", dir: repoDir, allow: ["CLAUDE.md", "docs"] },
  ];
}

const DENY = /(^|\/)(\.env[^/]*|\.git|node_modules|[^/]*(secret|credential|token)[^/]*|[^/]*\.(pem|key))(\/|$)/i;

export function resolveVirtual(roots: Root[], vpath: string): { root: Root; abs: string; rel: string } {
  const clean = vpath.replace(/^\/+/, "").replace(/\/+$/, "");
  const [head, ...rest] = clean.split("/");
  const root = roots.find((r) => r.name === head);
  if (!root) throw new Error(`Path harus diawali salah satu: ${roots.map((r) => r.name + "/").join(", ")}`);
  const rel = rest.join("/");
  if (rel.split("/").includes("..")) throw new Error("Path tidak boleh memuat '..'");
  if (DENY.test(rel)) throw new Error("Path ini tidak boleh dibaca.");
  if (root.allow.length && rel && !root.allow.some((a) => rel === a || rel.startsWith(a + "/"))) {
    throw new Error(`Di ${root.name}/ hanya boleh: ${root.allow.join(", ")}`);
  }
  const base = realpathSync(root.dir);
  const abs = realpathSync(join(base, rel));
  if (abs !== base && !abs.startsWith(base + sep)) throw new Error("Path keluar dari akar yang diizinkan.");
  const realRel = relative(base, abs).split(sep).join("/");
  if (DENY.test(realRel)) throw new Error("Path ini tidak boleh dibaca.");
  return { root, abs, rel: realRel };
}

export interface Entry {
  path: string;
  type: "dir" | "file";
  size?: number;
}

export function listDir(roots: Root[], vpath: string): Entry[] {
  if (!vpath.replace(/\//g, "")) return roots.map((r) => ({ path: r.name + "/", type: "dir" }));
  const { root, abs, rel } = resolveVirtual(roots, vpath);
  const out: Entry[] = [];
  for (const d of readdirSync(abs, { withFileTypes: true })) {
    if (d.name.startsWith(".")) continue;
    const childRel = rel ? `${rel}/${d.name}` : d.name;
    if (DENY.test(childRel)) continue;
    if (root.allow.length && !root.allow.some((a) => childRel === a || childRel.startsWith(a + "/") || a.startsWith(childRel + "/"))) continue;
    const vp = `${root.name}/${childRel}`;
    if (d.isDirectory()) out.push({ path: vp + "/", type: "dir" });
    else if (d.isFile()) out.push({ path: vp, type: "file", size: statSync(join(abs, d.name)).size });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function readText(roots: Root[], vpath: string, offset = 0): { text: string; total: number; next?: number } {
  const { abs } = resolveVirtual(roots, vpath);
  if (!statSync(abs).isFile()) throw new Error("Bukan file — pakai list_files untuk folder.");
  const buf = readFileSync(abs);
  const slice = buf.subarray(offset, offset + MAX_READ);
  const next = offset + MAX_READ < buf.length ? offset + MAX_READ : undefined;
  return { text: slice.toString("utf8"), total: buf.length, next };
}

function* walk(roots: Root[], root: Root, rel: string, depth: number): Generator<{ vpath: string; abs: string }> {
  if (depth > 8) return;
  const abs = rel ? join(root.dir, rel) : root.dir;
  for (const d of readdirSync(abs, { withFileTypes: true })) {
    if (d.name.startsWith(".")) continue;
    const childRel = rel ? `${rel}/${d.name}` : d.name;
    if (DENY.test(childRel)) continue;
    if (root.allow.length && !root.allow.some((a) => childRel === a || childRel.startsWith(a + "/") || a.startsWith(childRel + "/"))) continue;
    if (d.isDirectory()) yield* walk(roots, root, childRel, depth + 1);
    else if (d.isFile() && TEXT_EXT.test(d.name)) yield { vpath: `${root.name}/${childRel}`, abs: join(root.dir, childRel) };
  }
}

export interface Hit {
  path: string;
  line: number;
  text: string;
}

/** Cari teks (case-insensitive) di semua dokumen konteks. */
export function search(roots: Root[], needle: string, limit = 60): Hit[] {
  const n = needle.toLowerCase();
  const hits: Hit[] = [];
  for (const root of roots) {
    for (const f of walk(roots, root, "", 0)) {
      let content: string;
      try {
        if (statSync(f.abs).size > 2_000_000) continue;
        content = readFileSync(f.abs, "utf8");
      } catch {
        continue;
      }
      if (!content.toLowerCase().includes(n)) continue;
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(n)) {
          hits.push({ path: f.vpath, line: i + 1, text: lines[i].slice(0, 300) });
          if (hits.length >= limit) return hits;
        }
      }
    }
  }
  return hits;
}
