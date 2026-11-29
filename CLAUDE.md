# CLAUDE.md — gwg

> Workspace-wide conventions (language, git, build, architecture, testing, collaboration):
> [`c:\skripte\private\general stuff\CLAUDE.md`](../../private/general%20stuff/CLAUDE.md)

---

## Project overview

Maintenance tool for the money-laundering act (GwG) duties of a tax advisory firm: risk classes and
groups, identification status per client, rolling review deadlines, dunning ladder for missing documents,
sanctions-list screening with a traffic light, the yearly audit (exception lists) and retention/deletion
deadlines. One offline HTML file (React/Vite singlefile), data only on the device. Created 2026-11-23.

**Scope decision (Tobias, 2026-11-23):** purely local. **No `device-sync`.** Storage is `local-vault`
(encrypted) with export/import of a backup file; navigation is `rad-navi`. Stage 1: lists and deadlines
only (no letters/PDF). Data comes in as CSV exports (mandates + persons; columns to be fixed with the real
export header). The tool decides nothing legally: it tracks, reminds and
documents; a human signs off.

**Platform:** web (single HTML file) · **Language:** TypeScript + React 19
**Architecture:** UI-free logic layer `src/logic/` (model, config as data, rules, sanctions, calendar
maths; "today" is always a parameter, errors are codes) and a thin UI `src/ui/`. Private companion repo:
`gwg-privat` (data only: the original requirements text and the legal review notes).

## Key rules

- **Public repo (AGPLv3 + commercial):** no real client data, no private project names, in files and in
  git history. `.gitignore` blocks `*.gwg.json`, `*.pdf`, `*.xml`, `*.csv`, `*.xlsx`.
- The numbers in `src/logic/config.ts` (36/24/12 months, 14/28/42 days, similarity 0.85/0.9) are a
  **starting proposal, not law**. The statute names none of them; each firm fixes them in its risk
  analysis. Never present them as legal requirements.
- Requirements source: `docs/privat/vorgaben.md` (companion repo). It is an AI chat transcript with
  unverified legal claims — verify before building each rule (see Known Limitations).

---

## Project Directory

| File/Folder                                                             | Purpose                                                                                                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`                                                             | Project documentation and conventions                                                                                            |
| `README.md`                                                             | Short description (German), license section                                                                                      |
| `FEATURES_REQUIRED.md`                                                  | Critical user paths the audit validates                                                                                          |
| `docs/data-model.html`                                                  | Self-contained data-model reference (`tests/docs.test.ts` ties codes and numbers to it)                                          |
| `docs/datev-stammdaten.md`                                              | DATEVconnect master-data fields for the import: what gwg can fetch, what it keeps itself                                         |
| `docs/uebergabe-datev.md`                                               | Handover: DATEV import via the worker (fields, draft worker interface v1, fetch order, rules)                                    |
| `docs/uebergabe.md`                                                     | Handover for a new chat: state, decisions, open points in order                                                                  |
| `manual_tests/`                                                         | Human-tester instructions (German)                                                                                               |
| `src/logic/model.ts`                                                    | Types (`Mandate`, `RiskGroup`, `LegalForm`, status unions), `Reason` codes, `Result`                                             |
| `src/logic/config.ts`                                                   | All numbers and tables as data: intervals, dunning steps, retention, thresholds, legal forms                                     |
| `src/logic/time.ts`                                                     | Calendar maths without time zone (`addMonths` clamps month ends)                                                                 |
| `src/logic/rules.ts`                                                    | Check type, effective risk class, next review, dunning stage, retention, audit exception lists                                   |
| `src/logic/sanctions.ts`                                                | Name normalization, similarity, traffic light (`classifyMatch`)                                                                  |
| `src/logic/index.ts`                                                    | Public entry of the logic layer                                                                                                  |
| `src/logic/csv.ts`, `importCsv.ts`                                      | Strict CSV reader/writer; mandate/person import with preview (nothing silently dropped)                                          |
| `src/logic/datev.ts`, `datevClient.ts`, `datevFake.ts`                  | DATEV import via the worker: mapping, fetch procedure, fake worker (not tested against the real worker)                          |
| `src/logic/sanctionList.ts`                                             | EU list XML → compact index, screening, decisions with mandatory reason, list age                                                |
| `src/logic/data.ts`, `seal.ts`                                          | `AppData` validation (strict), encrypted storage/backup format (PBKDF2 + AES-GCM)                                                |
| `src/logic/ops.ts`, `tasks.ts`, `auditReport.ts`                        | All changes (each writes a log line), task list, audit export                                                                    |
| `src/ui/*.tsx`, `src/main.tsx`                                          | `local-vault` gate (`vault.ts`, `vaultTexts.ts`), store, `rad-navi` shell, pages (tasks, mandates, audit, sanctions, data, help) |
| `src/ui/helpTexts.ts`, `docs/hilfe.md`                                  | Help content as data (numbers from config); `.md` is generated and tested equal                                                  |
| `docs/ENTSCHEIDUNGEN_2026-11-28.md`                                     | Decisions taken without asking while Tobias was away (with way back)                                                             |
| `tests/`                                                                | Vitest per logic module and `docs`/`helpTexts`; `helpers.ts`                                                                     |
| `index.html`, `vite.config.ts`                                          | Single-file build (`vite-plugin-singlefile`), dev port 5178                                                                      |
| `package.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json` | Toolchain                                                                                                                        |
| `.github/workflows/tests.yml`                                           | Check "Tests": typecheck, lint, format, tests, build                                                                             |
| `.gitattributes`, `.gitignore`                                          | LF line endings; ignore rules                                                                                                    |
| `LICENSE`, `LICENSE_COMMERCIAL.md`, `CONTRIBUTING.md`                   | AGPLv3 + commercial                                                                                                              |

---

## Data Model

Authoritative reference: [`docs/data-model.html`](docs/data-model.html). Regenerate/align it in the same
session the model changes.

## Development Server Ports

| Server | Port |
| ------ | ---- |
| Vite   | 5178 |

## Known Limitations

- Screens exist since 2026-11-28 (tasks, mandates, audit, sanctions, import/backup, help) but are only checked by
  unit tests of the logic and one headless smoke run; gestures of `rad-navi` and phone layout need a human on a device
  (`manual_tests/02_bedienung.md`). No PDF letters. Audit rounds: see `docs/uebergabe.md` (round 1 started and aborted, no findings).
- Storage is `local-vault` (users mode, pinned to a commit) with German texts; the backup file is a separate
  password-sealed format (`seal.ts`). A lost password loses the data (no reset).
- **No roles or secret vault in a local single file.** The requirements ask for an officer-only area for
  suspicious-activity reports (tipping-off ban). A local file cannot enforce that; plan: keep report
  details outside the tool, store at most a reference.
- **Sanctions list:** matching rules are conservative (only a clearly different birth _year_ clears a name
  match). The EU list is fetched by hand (guided download, 4 steps; no relay for now, Tobias 2026-11-28; the link address is unverified). Thresholds 0.85/0.9 are untested guesses against real lists.
- **Legal claims in the requirements are unverified** (identification-expiry handling, § 23a reporting
  cases, retention start, goAML dates, AMLR transition 2027, treatment of a plain GbR). Check against the
  BStBK interpretation notes before each rule goes live.
- The firm's data comes from DATEV; which fields DATEVconnect delivers and which gwg must keep itself is
  measured in [`docs/datev-stammdaten.md`](docs/datev-stammdaten.md) (2026-11-27). Whether the browser may call
  DATEVconnect directly (CORS/Negotiate) is not checked; fallback CSV.
