import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Penyimpanan kecil berbasis file JSON (mode 600) untuk data yang harus
// selamat dari restart: client OAuth hasil dynamic registration (claude.ai
// mendaftar sekali, lalu memakai client_id itu terus) dan refresh token
// (disimpan sebagai hash, bukan nilai asli).
export class JsonStore<T> {
  private data: Record<string, T>;
  private readonly file: string;

  constructor(dir: string, name: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = join(dir, `${name}.json`);
    try {
      this.data = JSON.parse(readFileSync(this.file, "utf8")) as Record<string, T>;
    } catch {
      this.data = {};
    }
  }

  get(key: string): T | undefined {
    return this.data[key];
  }

  set(key: string, value: T): void {
    this.data[key] = value;
    this.flush();
  }

  delete(key: string): void {
    if (key in this.data) {
      delete this.data[key];
      this.flush();
    }
  }

  /** Hapus entri yang tak lolos predikat (mis. kedaluwarsa). */
  prune(keep: (v: T) => boolean): void {
    let changed = false;
    for (const [k, v] of Object.entries(this.data)) {
      if (!keep(v)) {
        delete this.data[k];
        changed = true;
      }
    }
    if (changed) this.flush();
  }

  private flush(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    renameSync(tmp, this.file);
    chmodSync(this.file, 0o600);
  }
}
