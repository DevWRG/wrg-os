# .claude — skill & agent proyek

Skill (`skills/`) dan subagent (`agents/`) Claude Code yang ikut dimuat di setiap sesi di repo ini.

## Asal-usul

Diambil selektif dari [affaan-m/ECC](https://github.com/affaan-m/ECC) v2.2.3 (commit `4adeee6`, MIT —
lihat `ECC-LICENSE`), lalu **disunting** agar sesuai wrg-os: pnpm (bukan npm/npx), migrasi SQL manual
forward-only, tanpa Supabase/RLS, OpenRouter (bukan Anthropic SDK), dan tanpa rujukan ke skill/agent/hook
ECC yang tidak ikut diambil. Hook, rules, memory, dan installer ECC **tidak** diambil.

| Skill | Agent |
|---|---|
| api-design, cost-aware-llm-pipeline, database-migrations, error-handling, nextjs-turbopack, postgres-patterns, python-patterns, python-testing, react-patterns, react-performance, regex-vs-llm-structured-text, search-first, typescript-patterns, verification-loop | build-error-resolver, database-reviewer, fastapi-reviewer, pr-test-analyzer, python-reviewer, react-reviewer, security-reviewer, silent-failure-hunter, type-design-analyzer, typescript-reviewer |

Sengaja **tidak** diambil (dibaca penuh, lalu ditolak):

- `tdd-workflow`: commit otomatis per tahap, menjalankan script dari `~/.claude`, dan mewajibkan coverage 80%.
- `fastapi-patterns`: berbasis SQLAlchemy + `create_all`.
- `backend-patterns`: contoh SQL keliru, berbasis Supabase/Redis.
- `frontend-patterns`: duplikat react-patterns.
- `e2e-testing`: repo tidak memakai Playwright.
- `coding-standards`: bertentangan dengan konvensi repo.
- Agent `performance-optimizer`: menjalankan `npx` tanpa versi tetap, juga lighthouse.
- Agent `react-build-resolver`: memakai `npm i`, dan sebagian besar isinya untuk Vite/CRA.
- Agent `code-explorer`: duplikat agent Explore bawaan.

## Aturan

Aturan proyek di `CLAUDE.md` selalu menang atas isi skill/agent di sini. Menambah skill dari luar:
baca penuh dulu (cari instruksi commit/push/install/curl, rujukan menggantung), sunting, lalu PR.
