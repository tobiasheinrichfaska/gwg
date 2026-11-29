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
(encrypted) where possible; only active backups/exports are **not** encrypted by the tool, protecting them is the
job of the downstream process (storage/backup); navigation is `rad-navi`. Stage 1: lists and deadlines
only (no letters/PDF). Data comes in via the DATEV worker (see `docs/uebergabe-datev.md`); CSV export (mandates + persons) is the fallback. The tool decides nothing legally: it tracks, reminds and
documents; a human signs off.

**Platform:** web (single HTML file) · **Language:** TypeScript + React 19
**Architecture:** UI-free logic layer `src/logic/` (model, config as data, rules, sanctions, calendar
maths; "today" is always a parameter, errors are codes) and a thin UI `src/ui/`. Private companion repo:
`gwg-privat` (data only: the original requirements text and the legal review notes).

## Key rules

- **Remote:** `origin` exists on GitHub; pushes to the working branch and PRs are the normal way. The repo is
  public, so still no real client data.
- **Public repo (AGPLv3 + commercial):** no real client data, no private project names, in files and in
  git history. `.gitignore` blocks `*.gwg.json`, `*.pdf`, `*.xml`, `*.csv`, `*.xlsx`.
- The numbers in `src/logic/config.ts` (36/24/12 months, 14/28/42 days, similarity 0.85/0.9) are a
  **starting proposal, not law**. The statute names none of them; each firm fixes them in its risk
  analysis. Never present them as legal requirements.
- Requirements source: `docs/privat/vorgaben.md` (in the companion repo; locally only if copied here). It is an AI chat transcript with
  unverified legal claims — verify before building each rule (see Known Limitations).

---

## Project Directory

| File/Folder                                                                      | Purpose                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`                                                                      | Project documentation and conventions                                                                                                                                                                                                                                                                 |
| `README.md`                                                                      | Short description (German), license section                                                                                                                                                                                                                                                           |
| `FEATURES_REQUIRED.md`                                                           | Critical user paths the audit validates                                                                                                                                                                                                                                                               |
| `docs/data-model.html`                                                           | Self-contained data-model reference (`tests/docs.test.ts` ties codes and numbers to it)                                                                                                                                                                                                               |
| `docs/datev-stammdaten.md`                                                       | DATEVconnect master-data fields for the import: what gwg can fetch, what it keeps itself                                                                                                                                                                                                              |
| `docs/uebergabe-datev.md`                                                        | Handover: DATEV import via the worker (fields, draft worker interface v1, fetch order, rules)                                                                                                                                                                                                         |
| `docs/uebergabe.md`                                                              | Handover for a new chat: state, decisions, open points in order                                                                                                                                                                                                                                       |
| `manual_tests/`                                                                  | Human-tester instructions (German)                                                                                                                                                                                                                                                                    |
| `src/logic/model.ts`                                                             | Types (`Mandate`, `RiskGroup`, `LegalForm`, status unions), `Reason` codes, `Result`                                                                                                                                                                                                                  |
| `src/logic/config.ts`                                                            | All numbers and tables as data: intervals, dunning steps, retention, thresholds, legal forms                                                                                                                                                                                                          |
| `src/logic/time.ts`                                                              | Calendar maths without time zone (`addMonths` clamps month ends)                                                                                                                                                                                                                                      |
| `src/logic/rules.ts`                                                             | Check type, effective risk class, next review, dunning stage, retention, audit exception lists                                                                                                                                                                                                        |
| `src/logic/sanctions.ts`                                                         | Name normalization, similarity (`nameSimilarity`, `companyNameSimilarity`), traffic light (`classifyMatch`)                                                                                                                                                                                           |
| `SECURITY.md`, `docs/AUFTRAG_2026-11-27.md`, `docs/HINWEIS_2026-11-27_pakete.md` | Security policy; order and note of 2026-11-27                                                                                                                                                                                                                                                         |
| `src/logic/import.ts`                                                            | Import logic: strict CSV reader, date parsers, row mapping, `importMandates`, worker v1 types and `mapWorkerResponse`                                                                                                                                                                                 |
| `src/logic/relations.ts`                                                         | Clarification list for relations between parties (persons AND companies): keys, fingerprints, decisions, rules, `resolveRelations`, file format, chain lookup (`naturalPersonsBehind`), `screeningTargets`                                                                                            |
| `src/logic/clarification.ts`                                                     | Wiring of the import to the clarification list (round 16): `clarificationInput(importResult, stored?)` = arguments of `resolveRelations` plus the mandate parties for `screeningTargets`; `clarify` = resolve + screening + `onlyIgnored`                                                             |
| `src/logic/legalforms.ts`                                                        | Own legal forms (round 17): `LegalFormBook` (own forms + added spellings on top of the built-in `LEGAL_FORMS`), `addCustomForm`, `addAlias`, `changeCustomForm` (log + `affectedMandates`), `removeCustomForm`, `effectiveLegalForms`, `legalFormSet`, `resolveLegalFormQuestion`, strict file format |
| `src/logic/index.ts`                                                             | Public entry of the logic layer                                                                                                                                                                                                                                                                       |
| `src/ui/App.tsx`, `src/main.tsx`                                                 | UI shell (placeholder so far)                                                                                                                                                                                                                                                                         |
| `tests/`                                                                         | Vitest: `time`, `rules`, `sanctions`, `import`, `relations`, `clarification` (end to end + 3000-case fuzz), `legalforms` (own forms, end to end with the import, 3000-case fuzz), `docs`; `helpers.ts`, `fakeWorker.ts` (test double of worker v1)                                                    |
| `index.html`, `vite.config.ts`                                                   | Single-file build (`vite-plugin-singlefile`), dev port 5178                                                                                                                                                                                                                                           |
| `package.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json`          | Toolchain                                                                                                                                                                                                                                                                                             |
| `.github/workflows/tests.yml`                                                    | Check "Tests": typecheck, lint, format, tests, build                                                                                                                                                                                                                                                  |
| `.gitattributes`, `.gitignore`                                                   | LF line endings; ignore rules                                                                                                                                                                                                                                                                         |
| `LICENSE`, `LICENSE_COMMERCIAL.md`, `CONTRIBUTING.md`                            | AGPLv3 + commercial                                                                                                                                                                                                                                                                                   |

---

## Data Model

Authoritative reference: [`docs/data-model.html`](docs/data-model.html). Regenerate/align it in the same
session the model changes.

## Development Server Ports

| Server | Port |
| ------ | ---- |
| Vite   | 5178 |

## Known Limitations

- Only the logic exists: no screens, no storage, no fetch layer (`src/io`) for the DATEV worker, no PDF
  letters, no `local-vault` or `rad-navi` wiring yet. Dunning, audit, retention and sanctions are rules, not workflows.
- Storage uses `local-vault` (encrypted, not wired yet). Active backups/exports are not encrypted by the tool;
  protecting them is the job of the downstream process (storage/backup).
- **No roles or secret vault in a local single file.** The requirements ask for an officer-only area for
  suspicious-activity reports (tipping-off ban). A local file cannot enforce that; plan: keep report
  details outside the tool, store at most a reference.
- **Sanctions list:** matching rules are conservative (only a clearly different birth _year_ clears a name
  match). The download of the EU list needs a network call, which conflicts with "no network"; open
  (manual file import is the likely answer). Thresholds 0.85/0.9 are untested guesses against real lists.
- **Name matching is a starting heuristic, not proven.** Titles are ignored, contained partial names and a
  small variant table (Mohamed/Muhammad, Alexander/Aleksandr, Gaddafi/Qadhafi) are caught; transliteration
  between scripts is **not** done (Cyrillic/Arabic names compare only as written), the letter and variant
  tables are incomplete, and a name below 0.85 is green whatever the birth date. Full matching over the
  26 MB list is untuned (minutes in the UI thread, needs an index and a worker). A list entry with several
  birth dates must go through `classifyMatchAny`. Partial names (also with typos) and CJK names without
  spaces are held at yellow by rule, not by proof; a human reads those hits.
- **Open rule:** the mandatory reason when a risk group deviates from the suggestion (`riskReason`) is not
  enforced: the data has no "suggestion" yet. An inactive mandate without end date has no retention date and
  is not flagged.
- **Sanctions matching, remaining limits:** Traditional vs. simplified Han characters are not unified
  (a list entry in one script misses the other); Hangul given names with the same first name flood
  (single token, 60 % rule); a partial name contained in a name with middle names stays yellow on purpose
  ('Hans Müller' → 'Hans Peter Müller'; pinned by a test). A `null` entry in the mandate list throws a
  `TypeError`: the caller must validate the list first.
- **Legal claims in the requirements are unverified** (identification-expiry handling, § 23a reporting
  cases, goAML dates, AMLR transition 2027, treatment of a plain GbR). Check against the
  BStBK interpretation notes before each rule goes live. The retention rule (5 years after the end of the
  termination year) was checked legally by Tobias on 2026-11-29.
- The firm's data comes from DATEV; which fields DATEVconnect delivers and which gwg must keep itself is
  measured in [`docs/datev-stammdaten.md`](docs/datev-stammdaten.md) (2026-11-27). Whether the browser may call
  DATEVconnect directly (CORS/authentication) is not checked; fallback CSV.
- **Uneinheitliches Fehlerverhalten / offene Randfälle der Logik:** `addDays`/`addMonths` werfen bei
  nicht-endlichen oder nicht-ganzzahligen Werten (`addMonths` zusätzlich bei |Monate| > 4800), `daysBetween`
  bei ungültigem Datum; `nextReviewDate` und `dunningStage` WERFEN bei ungültigem Eingabedatum (Aufrufer ruft
  vorher `checkMandate`); `nextReviewDate`/`retentionDueFrom` liefern `null`, wenn das ERGEBNIS kein gültiger
  Key ist, `retentionDueFrom` auch bei ungültigem Eingabedatum. Mandate mit `lastCheckOn` ab ca. 2199 haben
  daher kein Prüfdatum. `nameSimilarity` liefert NaN (gelb) bei Namen über `MAX_NAME_LENGTH` Zeichen oder mit
  mehr als `MAX_NAME_TOKENS` Wörtern (Länge vor, Wortzahl nach der Normalisierung); Aufrufer dürfen das Ergebnis
  NIE direkt mit `>=`/`<` vergleichen, nur über `classifyMatch`/`classifyMatchAny` (NaN = gelb); `normalizeName`
  kappt nicht. `checkMandate` (ohne `today`) akzeptiert `lastCheckOn`/`firstRequestOn` in der Zukunft, ebenso `endedOn` vor
  `lastCheckOn`; `auditExceptions` legt Mandate mit solchen Zukunftsdaten (nach `today`) sowie identifizierte Mandate
  ohne berechenbaren Prüftermin in `invalid`. `DISCREPANCY_RECHECK_DAYS` hat noch keine Regel. `LEGAL_FORMS` kennt 18 Formen (Stille Gesellschaft kam am 2026-11-29 als VORSCHLAG dazu: Typ C ohne Registerabruf, wie die nicht eingetragene GbR; Bestätigung durch Tobias offen; eG, SE, GmbH & Co. KG, nicht eingetragener Verein kamen am 2026-11-29 dazu: alle Typ C, die nicht eingetragenen Formen ohne Registerabruf; die Einordnung ist Tobias' Entscheidung vom 2026-11-29). Transparenzregister-Pflicht der nicht eingetragenen Formen (GbR, Verein) nach Sekundärquellen nicht gegeben, offen, siehe `gwg-privat/docs/privat/rechtspruefung.md`. PEP/H-04-Redundanz ungeprüft.
- **Import (`src/logic/import.ts`), open points:** the logic is built and tested with invented data only; no screen
  and no `src/io` client yet. The CSV column names (`DEFAULT_MANDATE_COLUMNS`, `DEFAULT_PERSON_COLUMNS`) and the
  spelling tables (`LEGAL_FORM_ALIASES`, `PERSON_ROLE_ALIASES`) are a starting proposal until the real export
  header is known. An open quote swallows the rest of the file (reported once at its start line). A duplicate
  mandate number takes over NONE of its rows (reported in `duplicates`); the comparison with an earlier stand
  (new, changed, vanished) and the rule "a new fetch never overwrites what gwg keeps itself" are not built:
  `importMandates` and `mapWorkerResponse` return fresh mandates with the gwg defaults (idStatus 'leer', no group,
  no PEP). Roles outside the fixed list (spouse, child, lawyer, ...) are no longer rejected (round 16): they are
  relations with `role` null in the clarification list; an ignore list is not needed, a rule per relation text does it.
- **Import result flags:** `ImportResult.empty` (0 mandates taken over) and `incomplete` (a bad quote swallowed
  part of a CSV, see `swallowedLines`; or worker calls failed) must be shown by the caller: "0 mandates" or an
  incomplete stand is never to be read as "everything vanished" or as the whole stand. Worker failures carry `ref`
  and HTTP `status`; a repeated addressee id is reported (`duplicate-id`) and neither entry used; two natural persons
  in one relationship are not guessed (`ambiguous-relationship`, core-role texts only; round 16).
- **Mandate numbers are plain text:** `0123` and `123` stay different mandates (no stripping of leading zeros); if
  DATEV or a spreadsheet drops zeros, the same mandate can appear twice under two numbers.
- **CSV with a mapped `idStatus` / `lastCheckOn`:** a custom column mapping may take these from the file (intended);
  the default mapping leaves them empty (`idStatus` 'leer'). Whoever maps them vouches for the file.
- **Later CSV/XLSX export:** cells starting with `=`, `+`, `-` or `@` must be defused (formula injection) when that
  export is built; not built yet.
- **Worker v1, gaps against `docs/uebergabe-datev.md`:** the draft does not say (a) the fields of the `legal-forms`
  catalog (assumed `id`, `name`), (b) the value of `has_addressee_type`/`is_addressee_type` for a natural person
  (assumed `natural_person`, table `WORKER_NATURAL_PERSON_TYPES`; every other non-empty text counts as a company; since round 16 `not-natural-person` is no longer produced),
  (c) the date format of `client_to` and `date_of_birth` (assumed `YYYY-MM-DD`; a datetime is rejected as `bad-date`),
  (d) whether list answers are plain arrays, (e) how a mandate that is a natural person without a legal form is
  classed (assumed `natuerliche-person`, `WORKER_NATURAL_PERSON_LEGAL_FORM`). `WorkerResponse` is gwg's own
  assembly of the fetch calls (with a `failures` list), not a worker field. Check all five against the real worker.
  Round 16 adds three more assumptions: (f) the company name of a NON-client addressee (`name`, else
  `detail.registered_company_name`; without a name the relation is rejected `bad-id`), (g) the register number
  (`detail.registration_number`, else null), (h) the DIRECTION of a relationship (see the next point).
- **Relations clarification list (`src/logic/relations.ts`), open points:** the logic is built and tested with invented
  persons only. WIRED to `importMandates`/`mapWorkerResponse` in round 16 (see the next point). Where the decisions
  and rules are stored (`local-vault`) is open; `serializeDecisions`/`parseDecisions` only define the file. The caution
  list `RULE_CAUTION_KINDS` is a starting proposal (substring match on the normalized text), not a legal list. A core
  role (aliases in `PERSON_ROLE_ALIASES`) is always accepted; no decision or rule can ignore it. `personKeyOf` alone can MERGE two people (father/son of one name without birth date in one mandate, same name and birth year): build keys with `buildPersonKeys`, pass its `ambiguous` set to `resolveRelations` (those relations stay open, `mehrdeutige-person`). Without a birth date the key holds the mandate number, so the same person in two mandates has two keys and needs two decisions. A rule or a 'not relevant' decision on a text containing a core-role alias or a stem of `RULE_CAUTION_KINDS` needs `confirmed`; a record without it is never applied (`unbestaetigt`). A renamed person without DATEV id is not matched to the old decision automatically: it appears in `Resolved.stale` and its relation is open again (`veraltet`); a rule is never applied while a stale 'relevant' decision without its own relation carries the same text or shares a person (also when both persons are renamed at once); the pair is unordered (a decision counts only in its direction, the reverse stays open `veraltet`); an orphaned decision is removed only by `withdrawDecision` (explicit user action, returns a log entry the caller stores). Pass `recordId` PER PERSON (not per role row) to `buildPersonKeys`, else every row is its own record and the same person with two role rows in one mandate without a complete birth date is `mehrdeutige-person`; a complete birth date clears it. `RULE_CAUTION_KINDS` also holds stems/abbreviations (Teilhaber, UBO, GF, Vorst, Bevollm, Partner, ...); 'Partner' deliberately also catches Geschäfts-/Ansprechpartner (costs only a confirmation). A `null` entry in `relations`/`decisions`/`rules` throws a `TypeError`: the caller validates the lists first. Decision file limit: `MAX_DECISION_FILE_CHARS` (80 million characters). A decision key appearing twice in `resolveRelations` input: the last wins
  (the file reader rejects duplicates). `ruleCounts` counts relations (duplicates included), not distinct pairs.
- **Wiring of the import to the clarification list (round 16, decision Tobias 2026-11-29), `src/logic/clarification.ts`:**
  DONE: unknown roles and companies as parties are no longer rejected. `ImportResult` has `parties` (persons, companies
  AND the mandates themselves), `mandateParties`, `relations`, `ambiguous` (array, from `buildPartyKeys`), `legalFormQuestions`;
  `clarify`/`clarificationInput` hand them to `resolveRelations` and `screeningTargets` (option `alsoParties` screens a mandate
  without any relationship). `ImportResult.persons` stays for compatibility and is now REDUNDANT (derived from the core-role
  relations that hold directly at a mandate; to be dropped once screens read `relations`). `not-natural-person` has no producer
  any more (code kept); `bad-role` is only an empty/unusable relationship text (and the strict `mapPersonRow`). OPEN: storage of
  decisions/rules (`local-vault`), screens, the real worker. ASSUMED and unchecked: the DIRECTION (`from` holds the role at `to`: person
  at company; between two companies the non-client holds at the client; two like parties with a core role text stay
  `ambiguous-relationship`, other texts go has -> is; a chain of two non-client companies with a core role is therefore
  reported, not followed). SIMPLIFICATION: the mandate as a party is a company unless its legal form is in
  `PERSON_LIKE_LEGAL_FORMS` (then a person, named like the addressee when it has a name, else like the mandate: a sole
  proprietor and his owner are not kept apart beyond what DATEV delivers). A relationship counts when it hangs, over any
  chain of relationships, on an accepted mandate (the fetch layer must therefore also fetch the relationships of the
  reached addressees; the test double does this with `fetchAll(api, { follow: true })`, the real fetch order of the handover
  does not say so yet). CSV: the person key uses ONE record per (mandate number, name, first name, birth date); two different
  people with identical such fields in one mandate are one person; a year-only birth date in two mandates is ambiguous.
  Unknown legal forms: the mandate row stays rejected (`unknown-legal-form`) and is counted in `legalFormQuestions`
  (normalized text, exact count, at most 20 example mandate numbers); a company PARTY with an unknown form has `legalForm` null and
  counts too. Managing own legal forms and answering a question: `legalforms.ts` (round 17). Parties only in 'not relevant' relations are not
  screened by design and appear in `Clarification.onlyIgnored`.
- **Companies as parties in relations (2026-11-29, Tobias):** a relation can join persons and companies (`PartyIdentity`, `PartyKey`; `PersonIdentity`/`buildPersonKeys` stay as aliases). Company key: `datev:<id>` else name + legal form + register number; without both, two source records of the same name and legal form are `mehrdeutig` (never merged). The fingerprint of a company is name, legal form, register number (a renaming makes decisions stale). Direction ASSUMED: `Relation.from` holds the role at `to` (shareholder -> company); the real worker direction is unchecked. `naturalPersonsBehind` follows accepted `gesellschafter`/`betriebsinhaber` relations upwards (cycle guard, `MAX_CHAIN_DEPTH` = 10 is a starting proposal; deeper chains are reported in `truncated`). It is **NOT a legal determination of the beneficial owner**: no percentage thresholds, no control by other means (voting rights, trusts, agreements), only findability; a human decides. `screeningTargets` lists persons AND companies for the sanctions check; companies have no birth date, so a name at or above 0.85 is at least yellow. Wired to the import in round 16 (see above); no UI, no storage. The same company in two source records without register number and without id is ambiguous until the register number is completed.
- **Own legal forms (`src/logic/legalforms.ts`, round 17, Tobias 2026-11-29):** two layers: the built-in `LEGAL_FORMS` (never changed; the user only adds SPELLINGS, `addAlias`) and OWN forms (`addCustomForm`, key a-z/0-9/hyphens). Logic only: NO storage (where the book lives, `local-vault`, is open), NO screens; `serializeLegalFormBook`/`parseLegalFormBook` only define the file. The legal classification (check type, register lookup) of an own form is the USER'S responsibility; gwg keeps the book consistent and logs, nothing more. The caller MUST store the `FormChange` (old/new values) of `changeCustomForm`, the `QuestionLog` of `resolveLegalFormQuestion` and the `removed` record of `removeCustomForm`: the book holds only the current values. A change of check type or register flag changes the review duties of the mandates that use the form: `affectedMandates` lists them (from the mandate list the caller passes), the user must re-check them; gwg does not re-evaluate anything by itself. An own form can only be removed when no mandate or party uses it (`usedLegalFormKeys`). Every spelling belongs to exactly ONE form: key, label and aliases are compared with the import's comparison (case, blanks, dots) AND a looser one (`normalizeName` without blanks: hyphens, umlauts) against all built-in and own spellings; a collision is a code (`alias-collision`), never silent. With a book the lookup also falls back to the looser comparison, so the text of a `legalFormQuestions` entry (normalized) finds the spelling it was answered with; without a book (`BUILTIN_LEGAL_FORM_SET`, the default everywhere) the old behaviour is unchanged. Optional parameters: `checkMandate`/`auditExceptions` take `forms` (`effectiveLegalForms(book)`), `importMandates` the option `forms` and `mapWorkerResponse` a third parameter (both `legalFormSet(book)`); a caller that forgets them gets 'unknown-legal-form' for own forms (fail closed). Open: own forms are always companies in the clarification list (`PERSON_LIKE_LEGAL_FORMS` is a fixed table); the book file has no change log (the caller stores the entries); a file entry rejected on reading (collision with an EARLIER entry, file order decides) makes its mandates fail; questions with empty text or `kennung:<id>` cannot be answered by a spelling; 'Stille Gesellschaft' stays a PROPOSAL (confirmation by Tobias open).
- **Environment rule (Umfeld-Regel, 2026-11-29, Tobias):** if the ROLE or ENVIRONMENT of a party changes (new, removed or changed relation touching it), every relation of that party that was 'not relevant' becomes open again: a decision (`context`, signatures from `contextSignature`, computed WITHOUT the decided relation itself so it never reopens itself) and a rule hit (needs an `Acknowledgement` from `acknowledge`/`acknowledgeMany` for exactly the current environment, stored in `acknowledged`; `MAX_ACKNOWLEDGED`). Reasons `umfeld-geaendert` / `umfeld-unbekannt` in `open` and `stale`. Chains: a decision depends on the environment of all `dependsOn` parties. 'Relevant' decisions and core roles are untouched. File format stays version 1 with optional `context`/`acknowledged` (old files stay valid: open ONCE; a new file is not readable by an old strict reader). **Noise:** the environment counts EVERY relation, also not relevant ones, so in a party with many relations (hub company, large family) any new relation reopens all its 'not relevant' entries; this is intended but may flood the list. **Rules have no baseline:** a rule hit is open (`umfeld-unbekannt`) until acknowledged once (use `acknowledgeMany` for the first run); an open question for Tobias is whether a new rule hit should instead be hidden at first sight and only reopened by a later change. A decision made without `relations` stores no environment (open once). The signature is a 64-bit hash sum, not collision-free in theory. `decide`, `acknowledge`, `acknowledgeMany` and `resolveRelations` take the whole stand each time and build the environment index per call: LINEAR PER CALL (about 150 ms at 100 000 relations), so many calls on one stand cost quadratic time; for that pass `buildContextIndex(relations)` once (rebuild when the stand changes). Many acknowledgements: `mergeAcknowledgements` (Map), not `upsertAcknowledgement` in a loop. The signature format is now `c2` (the core ROLE is part of the environment entries, so a role change at the same text reopens); old `c1` signatures stay readable but are never compared: the relation is open once as `umfeld-unbekannt`. Acknowledgements: `acknowledge`/`acknowledgeMany` need the matching rule (`rules` parameter), a reason of at least 3 letters/digits (too long = `bad-risk-reason`), and `acknowledgeMany` returns a collective log `{decidedOn, reason, count, kinds}` that the CALLER MUST STORE: the decision file can hold it (optional field `acknowledgeLogs`, `appendAcknowledgeLog`, limit `MAX_ACKNOWLEDGE_LOGS`, strict reader like the other lists), but gwg does not store it by itself, the caller has to do it plus `skipped` with reason codes.
- **Audit 2026-11-29 (screening, companies, chains):** (1) `screeningTargets(accepted, open, identities)` now takes the OPEN relations too and returns every party of accepted AND open relations with `status` 'bestaetigt' | 'vorlaeufig' (provisional = known only through an open relation, still screen it); parties without identity are in `notScreened` (never silent); only a party that occurs EXCLUSIVELY in ignored relations is not screened, so the caller must pass `Resolved.accepted` and `Resolved.open` and must show `notScreened`. An ambiguous party key has one identity: only that one is screened. (2) Company names: `companyNameSimilarity` (removes the legal-form words of `COMPANY_FORM_TOKENS`, then the logic of `nameSimilarity`); callers use `similarityFor(target, listName)`, which picks the right function by `target.kind` (do not choose by hand). The word list is a STARTING PROPOSAL; dotted forms ('G.m.b.H.', 'S.A.'), transliteration (Cyrillic/Arabic company names) and translated names ('Oil Company' vs 'Neftegaz') are NOT solved; a shared bare core name is yellow by rule, not by proof. (3) `naturalPersonsBehind` assumes `from` holds the role at `to`; with the opposite assumption `persons` stays empty, which is no proof of "no owner": check `reverseHints` (not empty = suspected wrong direction, also shown for a real holding). (4) Diamond paths: of several equally short paths to the same person only ONE is returned (`persons[].path`, breadth first, smallest key first); a decision on a chain depends on that one path only, the other routes are not in `dependsOn`.
