// Round 33: the backup, restore and archive flows through the state container, the load error restore, and the pages rendered.
import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createVault, memoryEnvironment } from 'local-vault';
import { GWG_VAULT_CONFIG } from '../src/io/vaultStore.ts';
import { SessionContext } from '../src/ui/session.ts';
import {
  MAX_AUDIT_ARCHIVE_BYTES,
  MAX_AUDIT_LOG,
  MAX_BACKUP_BYTES,
  MemoryStore,
  addDays,
  archivePlan,
  auditRecordOf,
  exportAuditArchive,
  lastBackup,
  loadState,
  makeArchive,
  ok,
  planRestore,
  readArchiveFile,
  readBackupFile,
  type AppState,
  type AuditLogEntry,
  type BackupRead,
  type DateKey,
  type Result,
} from '../src/logic/index.ts';
import { LoadErrorScreen } from '../src/ui/Screens.tsx';
import { PageView } from '../src/ui/Pages.tsx';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import {
  BACKUP_UI,
  FILE_PROBLEM_TEXTS,
  LOG_UI,
  REASON_ACTIONS,
  REASON_TEXTS,
  RESTORE_SCREEN_UI,
} from '../src/ui/texts.ts';
import {
  applyArchiveFlow,
  applyRestore,
  readFileText,
  writeBackup,
} from '../src/ui/viewmodel/backupFlow.ts';
import {
  DEFAULT_LOG_QUERY,
  LOG_PAGE_SIZE,
  entryDetail,
  logFill,
  partyMatches,
  queryLog,
} from '../src/ui/viewmodel/logList.ts';
import { mandate } from './helpers.ts';
import { FailingStore, TODAY, randomState, rng, saveNow, value } from './storeHelpers.ts';

const html = (e: ReactElement) =>
  renderToString(e)
    .replace(/<!-- -->/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');
const open = (store: MemoryStore) => (): Promise<Result<StoreOpening>> =>
  Promise.resolve(ok({ store, swept: 0 }));
const make = (store: MemoryStore, today: DateKey = TODAY) =>
  new AppController(open(store), () => today);
async function app(mandates = 3, today: DateKey = TODAY, store = new MemoryStore()) {
  const c = new AppController(open(store), () => today);
  await c.start();
  value(
    await c.commit((s) => ({
      ...s,
      mandates: Array.from({ length: mandates }, (_, i) =>
        mandate({ id: String(100 + i), name: `Muster ${i} GmbH` }),
      ),
    })),
  );
  return { c, store };
}
const st = (c: AppController) => c.getSnapshot().state as AppState;
const render = (c: AppController, page: string) =>
  html(createElement(ControllerContext.Provider, { value: c }, createElement(PageView, { page })));
const read = async (text: string): Promise<BackupRead> => {
  const r = await readBackupFile(text);
  if (!r.ok) throw new Error(`refused: ${r.problem}`);
  return r.value;
};

describe('backup export through the container', () => {
  it('writes the file of the current stand, one entry, last backup from the log, survives a reload', async () => {
    const { c, store } = await app(3);
    expect(lastBackup(st(c))).toBeNull();
    const gen = st(c).generation;
    const w = value(await writeBackup(c));
    expect(w.logged.ok).toBe(true);
    expect(w.file.fileName).toBe(`gwg-backup-${TODAY}.gwg.json`);
    expect(st(c).generation).toBe(gen + 1);
    expect(st(c).logs.map((e) => e.kind)).toEqual(['backup-exported']);
    expect(lastBackup(st(c))?.on).toBe(TODAY);
    expect(lastBackup(st(c))?.checksum).toBe(w.file.checksum);
    // the file holds the stand BEFORE its own entry and reads back
    const back = await read(w.file.text);
    expect(back.state.mandates.length).toBe(3);
    expect(back.state.logs.length).toBe(0);
    // a new container sees the entry
    const again = make(store);
    await again.start();
    expect(lastBackup(st(again))?.checksum).toBe(w.file.checksum);
  });

  it('first save into an empty store: the entry is the first save (generation 1)', async () => {
    const c = make(new MemoryStore());
    await c.start();
    expect(c.getSnapshot().phase).toBe('empty');
    const w = value(await writeBackup(c));
    expect(w.logged.ok).toBe(true);
    expect(st(c).generation).toBe(1);
  });

  it('a full log: the file is made, the entry is refused (too-large), nothing is saved, the last backup does not move', async () => {
    const { c } = await app(1);
    const full: AuditLogEntry[] = Array.from({ length: MAX_AUDIT_LOG }, (_, i) => ({
      at: TODAY,
      kind: 'x',
      text: `e${i}`,
    }));
    value(await c.commit((s) => ({ ...s, logs: full })));
    const gen = st(c).generation;
    const w = value(await writeBackup(c));
    expect(w.logged).toEqual({ ok: false, reason: 'too-large' });
    expect(st(c).generation).toBe(gen);
    expect(lastBackup(st(c))).toBeNull();
    expect(c.getSnapshot().phase).toBe('ready');
  }, 60_000);
});

describe('restore through the container', () => {
  async function scenario() {
    const { c, store } = await app(3);
    const w = value(await writeBackup(c));
    const file = w.file.text;
    // the stand moves on: two more mandates, one removed
    value(
      await c.commit((s) => ({
        ...s,
        mandates: [
          ...s.mandates.slice(1),
          mandate({ id: '900', name: 'Neu GmbH' }),
          mandate({ id: '901', name: 'Neuer GmbH' }),
        ],
      })),
    );
    return { c, store, file };
  }

  it('the preview counts new/removed, the restore replaces everything and writes ONE entry with the numbers before and after', async () => {
    const { c, file } = await scenario();
    const r = await read(file);
    const plan = planRestore(st(c), r);
    expect(plan.diff?.mandates).toEqual({ added: 1, removed: 2, changed: 0, same: 2 });
    expect(plan.diff?.logs.removed).toBe(1); // the entry of the export is only in the current stand
    const before = st(c);
    const res = await applyRestore(c, r, plan);
    expect(res.ok).toBe(true);
    const now = st(c);
    expect(now.mandates.map((m) => m.id)).toEqual(['100', '101', '102']);
    expect(now.generation).toBe(before.generation + 1);
    expect(now.logs.map((e) => e.kind)).toEqual(['backup-restored']);
    const rec = value(auditRecordOf(now.logs[0] as AuditLogEntry)) as Record<string, any>;
    expect(rec.before.mandates).toBe(4);
    expect(rec.after.mandates).toBe(3);
    expect(rec.backupCreatedOn).toBe(TODAY);
    expect(rec.replacedGeneration).toBe(before.generation);
    expect(lastBackup(now)?.source).toBe('restored');
  });

  it('stale preview (the stand changed after it): refused, nothing saved, the app stays usable (no stale screen)', async () => {
    const { c, file } = await scenario();
    const r = await read(file);
    const plan = planRestore(st(c), r);
    value(
      await c.commit((s) => ({
        ...s,
        mandates: [...s.mandates, mandate({ id: '777', name: 'Zwischendurch GmbH' })],
      })),
    );
    const gen = st(c).generation;
    expect(await applyRestore(c, r, plan)).toEqual({ ok: false, reason: 'stale-state' });
    expect(st(c).generation).toBe(gen);
    expect(c.getSnapshot().phase).toBe('ready');
    expect(st(c).mandates.some((m) => m.id === '777')).toBe(true);
  });

  it('another tab saved in between: stale-state, the tab switches to the stale screen and nothing is overwritten', async () => {
    const { c, store, file } = await scenario();
    const r = await read(file);
    const plan = planRestore(st(c), r);
    const other = make(store);
    await other.start();
    value(await other.commit((s) => ({ ...s, mandates: [] })));
    const res = await applyRestore(c, r, plan);
    expect(res).toEqual({ ok: false, reason: 'stale-state' });
    expect(c.getSnapshot().phase).toBe('stale');
    expect(value(await loadState(store))?.state.mandates.length).toBe(0);
  });

  it('refuses a damaged, foreign, oversize or non-backup file, each with its own problem and its own German text, and changes nothing', async () => {
    const { c, file } = await scenario();
    const gen = st(c).generation;
    const problems: Record<string, string> = {};
    const tryText = async (key: string, text: string) => {
      const r = await readBackupFile(text);
      expect(r.ok, key).toBe(false);
      if (!r.ok) problems[key] = r.problem;
    };
    const d = JSON.parse(file);
    await tryText('format', JSON.stringify({ ...d, format: 'x' }));
    await tryText('version', JSON.stringify({ ...d, version: 9 }));
    await tryText(
      'checksum',
      JSON.stringify({ ...d, parts: { ...d.parts, logs: `${d.parts.logs} ` } }),
    );
    await tryText('keys', JSON.stringify({ ...d, boese: 1 }));
    await tryText('json', file.slice(0, 200));
    await tryText('archive', value(await exportAuditArchive([], TODAY)));
    expect(problems).toEqual({
      format: 'wrong-format',
      version: 'wrong-version',
      checksum: 'bad-checksum',
      keys: 'unknown-keys',
      json: 'not-json',
      archive: 'is-other-file',
    });
    expect(
      new Set(Object.values(problems).map((p) => FILE_PROBLEM_TEXTS.backup[p as 'not-json'])).size,
    ).toBe(6);
    // oversize: refused by the size, the text is never read
    let readCalled = false;
    const big = {
      size: MAX_BACKUP_BYTES + 1,
      text: () => ((readCalled = true), Promise.resolve('')),
    };
    expect(await readFileText(big, 'backup')).toMatchObject({ ok: false, problem: 'too-large' });
    expect(readCalled).toBe(false);
    expect(
      await readFileText({ size: MAX_AUDIT_ARCHIVE_BYTES + 1, text: big.text }, 'archive'),
    ).toMatchObject({ ok: false, problem: 'too-large' });
    expect(
      await readFileText({ size: 1, text: () => Promise.reject(new Error('x')) }, 'backup'),
    ).toMatchObject({ ok: false, problem: 'unreadable' });
    expect(await readFileText({ size: 2, text: () => Promise.resolve('ab') }, 'backup')).toEqual({
      ok: true,
      text: 'ab',
    });
    expect(st(c).generation).toBe(gen);
  });
});

describe('restore from the load error screen (controller)', () => {
  async function damaged(how: 'checksum' | 'pointer' | 'part') {
    const { c, store } = await app(4);
    const w = value(await writeBackup(c));
    value(await c.commit((s) => ({ ...s, mandates: s.mandates.slice(0, 1) })));
    const p = JSON.parse(store.data.get('state/current') as string);
    const g = p.current.generation;
    if (how === 'checksum') store.data.set(`state/g${g}/mandates`, 'kaputt');
    else if (how === 'part') store.data.delete(`state/g${g}/mandates`);
    else store.data.delete('state/current');
    if (how !== 'pointer') {
      const pg = p.previous?.generation;
      if (pg) store.data.set(`state/g${pg}/mandates`, 'kaputt');
    }
    const fresh = make(store);
    await fresh.start();
    return { fresh, store, file: w.file.text };
  }

  it.each(['checksum', 'part', 'pointer'] as const)(
    '%s damage: restore replaces it, entry says the old stand was unreadable',
    async (how) => {
      const { fresh, store, file } = await damaged(how);
      expect(fresh.getSnapshot().phase).toBe('error');
      const r = await read(file);
      // never without the confirmation flag
      expect((await fresh.restoreFromBackup(r, false as true)).ok).toBe(false);
      expect(fresh.getSnapshot().phase).toBe('error');
      const res = await fresh.restoreFromBackup(r, true);
      expect(res.ok).toBe(true);
      expect(fresh.getSnapshot().phase).toBe('ready');
      expect(st(fresh).mandates.length).toBe(4);
      expect(st(fresh).logs.map((e) => e.kind)).toEqual(['backup-restored']);
      const rec = value(auditRecordOf(st(fresh).logs[0] as AuditLogEntry)) as Record<string, any>;
      expect(rec.before).toBeNull();
      expect(rec.unreadable).toBeTruthy();
      // a fresh start reads it
      const again = make(store);
      await again.start();
      expect(again.getSnapshot().phase).toBe('ready');
      expect(st(again).mandates.length).toBe(4);
      // and saving afterwards works
      value(await again.commit((s) => s));
    },
  );

  it('a store failure ("storage-failed") is no content error: no restore, nothing written', async () => {
    const { c, store } = await app(2);
    const w = value(await writeBackup(c));
    const failing = new MemoryStore();
    failing.data.set('state/current', store.data.get('state/current') as string);
    failing.get = () => Promise.reject(Object.assign(new Error('x'), {}));
    const f = make(failing);
    await f.start();
    expect(f.getSnapshot().phase).toBe('error');
    const before = new Map(failing.data);
    const res = await f.restoreFromBackup(await read(w.file.text), true);
    expect(res.ok).toBe(false);
    expect(failing.data).toEqual(before);
  });

  it('a write failure at ANY position leaves the damaged state in place; a second try works', async () => {
    const mk = async () => {
      const store = new FailingStore();
      value(await saveNow(store, { ...randomState(rng(5), 3), generation: 0 }));
      value(await saveNow(store, randomState(rng(6), 3)));
      const c0 = make(store);
      await c0.start();
      const file = value(await writeBackup(c0)).file.text;
      for (const k of [...store.data.keys()])
        if (/^state\/g\d+\/mandates$/.test(k)) store.data.set(k, 'kaputt');
      return { store, file };
    };
    for (let at = 0; at < 9; at++) {
      const { store, file } = await mk();
      const f = make(store);
      await f.start();
      expect(f.getSnapshot().phase).toBe('error');
      const original = new Map(store.data);
      store.failPutAt = store.puts + at;
      const res = await f.restoreFromBackup(await read(file), true);
      if (res.ok) continue; // a failure after the pointer only leaves a leftover
      expect(f.getSnapshot().phase).toBe('error');
      expect(f.getSnapshot().replaceError).toBe('storage-failed');
      expect(store.data.get('state/current')).toBe(original.get('state/current'));
      store.failPutAt = -1;
      expect((await f.restoreFromBackup(await read(file), true)).ok).toBe(true);
      expect(f.getSnapshot().phase).toBe('ready');
    }
  });
});

describe('load error screen: restore offered, never automatic', () => {
  const props = (over: Record<string, unknown> = {}) => ({
    reason: 'bad-checksum' as const,
    canReplace: true,
    replacing: false,
    replaceError: null,
    onReload: () => undefined,
    onReplace: () => undefined,
    onRestore: () => undefined,
    ...over,
  });
  const out = (p: ReturnType<typeof props>) => html(createElement(LoadErrorScreen, p));

  it('offered for content errors (bad-checksum, bad-response, bad-status), not for storage errors; the old two-step replace stays', () => {
    for (const reason of ['bad-checksum', 'bad-response', 'bad-status', 'bad-id'] as const)
      expect(out(props({ reason })), reason).toContain(RESTORE_SCREEN_UI.start);
    for (const reason of ['storage-failed', 'storage-full', 'stale-state'] as const)
      expect(out(props({ reason })), reason).not.toContain(RESTORE_SCREEN_UI.start);
    expect(out(props({ reason: 'bad-response' }))).toContain('Gespeicherte Daten ersetzen');
    expect(out(props({ reason: 'bad-checksum' }))).not.toContain('Gespeicherte Daten ersetzen');
    expect(out(props({ canReplace: false }))).not.toContain(RESTORE_SCREEN_UI.start);
    expect(out(props({ onRestore: undefined }))).not.toContain(RESTORE_SCREEN_UI.start);
  });
  it('the panel is closed at first (the warning only appears with an accepted file) and has its own file field', () => {
    const o = out(props());
    expect(o).not.toContain('screen-restore-file');
    expect(o).not.toContain(RESTORE_SCREEN_UI.warnTitle);
    const open = out(props({ initialRestoreOpen: true }));
    expect(open).toContain('screen-restore-file');
    expect(open).toContain(RESTORE_SCREEN_UI.intro);
    expect(open).not.toContain(RESTORE_SCREEN_UI.confirm);
  });
  it('actions mention the restore for damaged data', () => {
    expect(REASON_ACTIONS['bad-checksum']).toContain('Aus Sicherung wiederherstellen');
    expect(REASON_TEXTS['bad-checksum']).toBeTruthy();
  });
});

describe('log list view model', () => {
  const entries: AuditLogEntry[] = [
    {
      at: '2026-01-01',
      kind: 'mandate-edit',
      text: 'Mandat 200 bearbeitet',
      data: {
        json: JSON.stringify({
          mandateId: '200',
          reason: 'Neu eingestuft',
          changes: [{ field: 'riskGroupId', before: null, after: 'A-01' }],
        }),
      },
    },
    { at: '2026-01-02', kind: 'mandate-edit', text: 'Mandat 2001 bearbeitet' },
    {
      at: '2026-01-03',
      kind: 'import-merge',
      text: 'Import',
      data: { added: 3, note: 'Müller GmbH' },
    },
    { at: '2026-01-04', kind: 'backup-exported', text: 'Sicherung' },
  ];
  it('newest first, kind filter, whole-number mandate search, name search, free search', () => {
    expect(queryLog(entries, DEFAULT_LOG_QUERY)).toEqual([3, 2, 1, 0]);
    expect(queryLog(entries, { ...DEFAULT_LOG_QUERY, kind: 'mandate-edit' })).toEqual([1, 0]);
    expect(queryLog(entries, { ...DEFAULT_LOG_QUERY, party: '200' })).toEqual([0]);
    expect(queryLog(entries, { ...DEFAULT_LOG_QUERY, party: '2001' })).toEqual([1]);
    expect(queryLog(entries, { ...DEFAULT_LOG_QUERY, party: 'müller' })).toEqual([2]);
    expect(queryLog(entries, { ...DEFAULT_LOG_QUERY, search: 'neu eingestuft' })).toEqual([0]);
    expect(queryLog(entries, { kind: 'mandate-edit', party: '200', search: 'bearbeitet' })).toEqual(
      [0],
    );
    expect(queryLog(entries, { ...DEFAULT_LOG_QUERY, search: 'gibtesnicht' })).toEqual([]);
    expect(partyMatches('abc 200 x', '200')).toBe(true);
    expect(partyMatches('abc 2001 x', '200')).toBe(false);
    expect(partyMatches('x', '')).toBe(true);
  });
  it('details show old and new values and the reason', () => {
    const d = entryDetail(entries[0] as AuditLogEntry, (k) => LOG_UI.fieldLabels[k] ?? k);
    expect(d.reason).toBe('Neu eingestuft');
    const text = d.lines.map((l) => `${l.label}=${l.value}`).join('|');
    expect(text).toContain('Vorher=–');
    expect(text).toContain('Nachher=A-01');
    expect(text).toContain('Mandantennummer=200');
    expect(entryDetail(entries[1] as AuditLogEntry, (k) => k).lines).toEqual([]);
    const bad = entryDetail({ at: TODAY, kind: 'x', text: 'x', data: { json: '{nix' } }, (k) => k);
    expect(bad.unreadable).toBe(true);
  });
  it('very long values and lists are cut with a note, never thrown', () => {
    const rec = { list: Array.from({ length: 80 }, (_, i) => ({ i })), big: 'x'.repeat(5000) };
    const d = entryDetail(
      { at: TODAY, kind: 'x', text: 'x', data: { json: JSON.stringify(rec) } },
      (k) => k,
    );
    expect(d.lines.length).toBeLessThanOrEqual(121);
    expect(d.lines.every((l) => l.value.length <= 402)).toBe(true);
  });
  it('fill: counts, characters, warning from 80 %', () => {
    expect(logFill([]).warn).toBe(false);
    const f = logFill(Array.from({ length: 80_000 }, () => ({ at: TODAY, kind: 'x', text: 'y' })));
    expect(f.share).toBeCloseTo(0.8, 5);
    expect(f.warn).toBe(true);
    expect(
      logFill(Array.from({ length: 79_999 }, () => ({ at: TODAY, kind: 'x', text: 'y' }))).warn,
    ).toBe(false);
    expect(LOG_PAGE_SIZE).toBe(20);
  });
});

describe('archiving through the container', () => {
  it('two steps: the file first, the shortened log only through apply; the entry holds count, period and checksum; a changed prefix is refused', async () => {
    const { c } = await app(1);
    const many: AuditLogEntry[] = Array.from({ length: 50 }, (_, i) => ({
      at: addDays('2026-06-01', i),
      kind: 'mandate-edit',
      text: `Eintrag ${i}`,
    }));
    value(await c.commit((s) => ({ ...s, logs: many })));
    const plan = value(archivePlan({ logs: st(c).logs }, 10));
    const file = value(await makeArchive(plan, TODAY));
    // after step 1 nothing changed
    expect(st(c).logs.length).toBe(50);
    const res = await applyArchiveFlow(c, plan, file);
    expect(res.ok).toBe(true);
    const logs = st(c).logs;
    expect(logs.length).toBe(11);
    const e = logs[10] as AuditLogEntry;
    expect(e.kind).toBe('audit-archived');
    const rec = value(auditRecordOf(e)) as Record<string, any>;
    expect(rec).toMatchObject({
      archivedCount: 40,
      checksum: file.checksum,
      from: '2026-06-01',
      to: addDays('2026-06-01', 39),
    });
    const back = await readArchiveFile(file.text);
    expect(back.ok && back.value.entries).toEqual(many.slice(0, 40));
    // applying the same plan again: the log no longer starts with those entries
    expect(await applyArchiveFlow(c, plan, file)).toEqual({ ok: false, reason: 'stale-state' });
    expect(c.getSnapshot().phase).toBe('ready');
  });
});

describe('pages render', () => {
  it('Sicherung: unencrypted notice, never made, warning; after an export the last backup line and no warning', async () => {
    const { c } = await app(2);
    let out = render(c, 'sicherung');
    expect(out).toContain(BACKUP_UI.unencryptedTitle);
    expect(out).toContain(BACKUP_UI.lastNever);
    expect(out).toContain(BACKUP_UI.warnNever);
    expect(out).not.toContain('Noch nicht gebaut');
    value(await writeBackup(c));
    out = render(c, 'sicherung');
    expect(out).toContain('Letzte Sicherung: 29.11.2026 (heute)');
    expect(out).not.toContain(BACKUP_UI.warnNever);
  });
  it('a backup older than 30 days warns with its age (display only)', async () => {
    const { c } = await app(1, '2026-10-01');
    value(await writeBackup(c));
    const later = new AppController(
      open((c as unknown as { store: MemoryStore }).store),
      () => TODAY,
    );
    await later.start();
    const out = render(later, 'sicherung');
    expect(out).toContain('Die letzte Sicherung ist 59 Tage alt');
    expect(out).toContain('Startvorschlag des Tools, kein Gesetz');
  });
  it('Info page shows the last backup and the warning', async () => {
    const { c } = await app(1);
    const vault = createVault(GWG_VAULT_CONFIG, memoryEnvironment());
    await vault.startVault();
    const info = () =>
      html(
        createElement(
          SessionContext.Provider,
          { value: { vault, lock: () => undefined, tabLock: 'held' } },
          createElement(
            ControllerContext.Provider,
            { value: c },
            createElement(PageView, { page: 'info' }),
          ),
        ),
      );
    let out = info();
    expect(out).toContain('Letzte Sicherung');
    expect(out).toContain('noch nie');
    expect(out).toContain('data-testid="info-backup-warning"');
    value(await writeBackup(c));
    out = info();
    expect(out).toContain('29.11.2026 (heute)');
    expect(out).not.toContain('info-backup-warning');
  });
  it('Protokoll: fill line in the spec wording, entries newest first, archive section with the two steps', async () => {
    const { c } = await app(1);
    value(await writeBackup(c));
    const out = render(c, 'protokoll');
    expect(out).toContain('Protokoll 1 von 100.000 Einträgen');
    expect(out).toContain('von 20 MB');
    expect(out).toContain(LOG_UI.step1Title);
    expect(out).toContain(LOG_UI.step2Title);
    expect(out).toContain('Sicherung geschrieben');
    expect(out).toContain(LOG_UI.step2Needs);
    expect(out).not.toContain('log-fill-warning');
  });
});
