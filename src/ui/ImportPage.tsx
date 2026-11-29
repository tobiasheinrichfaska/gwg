// "Mandanten > Import": choose a CSV file, read it, see in plain words what was read, compare it with the stored stand,
// check the preview, confirm, save. The rules live in src/logic/ and the chain in `viewmodel/importFlow.ts`; this file draws.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  MAX_IMPORT_BYTES,
  effectiveLegalForms,
  type ImportResult,
  type PartyRef,
  type MergeResult,
  type MergeScope,
  type Reason,
  type SaveInfo,
} from '../logic/index.ts';
import { useApp } from './state/context.ts';
import {
  APPLY_ERROR_TEXTS,
  IMPORT_REASON_TEXTS,
  IMPORT_UI as T,
  NAV_TEXTS,
  formatDateDe,
} from './texts.ts';
import {
  ENCODINGS,
  SEPARATOR_CHOICES,
  applyImport,
  changeViews,
  fieldValueText,
  fileSizeProblem,
  importBlock,
  importSnapshotPlan,
  mergeCounts,
  previewMerge,
  rejectedPage,
  relationsView,
  runImport,
  summarizeImport,
  type ApplyMode,
  type Encoding,
  type ImportRun,
  type ImportRunError,
  type RelationsView,
  type SeparatorChoice,
} from './viewmodel/importFlow.ts';

const PAGE = 20;

interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

/** From this many bytes the parsing waits for one painted frame, so "Wird gelesen …" shows before the heavy work blocks the page. */
const HEAVY_BYTES = 1_000_000;

/** One painted frame (and a timer as the fallback for a hidden tab, where frames do not come). */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 250);
    const done = () => {
      clearTimeout(t);
      setTimeout(resolve, 0);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(done);
    else done();
  });
}

async function pick(file: File): Promise<PickedFile> {
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

function Group({
  title,
  count,
  help,
  open,
  children,
  testId,
}: {
  title: string;
  count: number;
  help?: string;
  open?: boolean;
  children?: ReactNode;
  testId: string;
}) {
  return (
    <details className="group" open={open} data-testid={testId}>
      <summary>
        <strong>{count}</strong> {title}
      </summary>
      {help && <p className="muted">{help}</p>}
      {children}
    </details>
  );
}

function MoreList<T>({
  items,
  render,
}: {
  items: readonly T[];
  render: (item: T, i: number) => ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  const n = Math.min(shown, items.length);
  return (
    <>
      <ul>{items.slice(0, n).map((it, i) => render(it, i))}</ul>
      {items.length > n && (
        <button type="button" className="btn" onClick={() => setShown(shown + 50)}>
          {T.showMore(items.length - n)}
        </button>
      )}
    </>
  );
}

function errorText(e: ImportRunError): string {
  if (e.kind === 'kodierung')
    return T.encodingInvalid(e.file === 'mandanten' ? T.fileMandates : T.filePersons);
  if (e.kind === 'utf16')
    return T.utf16Invalid(e.file === 'mandanten' ? T.fileMandates : T.filePersons);
  return IMPORT_REASON_TEXTS[e.reason];
}

function ResultView({ run }: { run: ImportRun }) {
  const r: ImportResult = run.result;
  const s = summarizeImport(r);
  const rej = rejectedPage(r.rejected, r.rejected.length);
  return (
    <section data-testid="import-result" aria-labelledby="res-title">
      <h2 id="res-title">{T.stepResult}</h2>
      {s.empty && (
        <div role="alert" className="box box-error" data-testid="flag-empty">
          <p>
            <strong>{T.emptyBanner}</strong>
          </p>
          <p>{T.emptyText}</p>
        </div>
      )}
      {s.incomplete && (
        <div role="alert" className="box box-error" data-testid="flag-incomplete">
          <p>
            <strong>{T.incompleteBanner}</strong>
          </p>
          {s.swallowed.map((q) => (
            <p key={q.line}>{T.incompleteQuote(q.line, q.lines)}</p>
          ))}
          <p>{T.incompleteText}</p>
        </div>
      )}
      {s.unreadRows > 0 && (
        <p role="alert" className="box box-warn">
          {T.unreadWarn(s.unreadRows)}
        </p>
      )}
      {run.warnings.map((w) => (
        <p key={w.file} role="alert" className="box box-error" data-testid="flag-mojibake">
          <strong>{T.looksUtf8(w.file === 'mandanten' ? T.fileMandates : T.filePersons)}</strong>{' '}
          {T.mojibakeBlocked}
        </p>
      ))}
      <h3>{T.numbersTitle}</h3>
      <dl className="facts" data-testid="import-numbers">
        <div>
          <dt>{T.taken}</dt>
          <dd data-testid="n-taken">{s.taken}</dd>
        </div>
        <div>
          <dt>{T.rejected}</dt>
          <dd data-testid="n-rejected">{s.rejected}</dd>
        </div>
        <div>
          <dt>{T.duplicates}</dt>
          <dd data-testid="n-duplicates">{s.duplicates}</dd>
        </div>
        <div>
          <dt>{T.unread}</dt>
          <dd data-testid="n-unread">{s.unreadRows}</dd>
        </div>
      </dl>
      {s.relations > 0 && <p className="box box-info">{T.personsInfo(s.relations)}</p>}
      {rej.items.length > 0 && (
        <Group
          title={T.rejectedTitle}
          count={s.rejected}
          testId="grp-rejected"
          open={s.rejected <= 5}
        >
          <MoreList
            items={r.rejected}
            render={(x, i) => (
              <li key={i}>
                <strong>{T.rejectedLine(x.line, T.sources[x.source] ?? x.source)}:</strong>{' '}
                {IMPORT_REASON_TEXTS[x.reason]}
              </li>
            )}
          />
        </Group>
      )}
      {r.duplicates.length > 0 && (
        <Group title={T.duplicatesTitle} count={r.duplicates.length} testId="grp-duplicates">
          <MoreList
            items={r.duplicates}
            render={(d) => <li key={d.id}>{T.duplicateLine(d.id, d.lines)}</li>}
          />
        </Group>
      )}
      {r.legalFormQuestions.length > 0 && (
        <Group
          title={T.questionsTitle}
          count={s.questions}
          help={T.questionsText}
          testId="grp-questions"
          open
        >
          <MoreList
            items={r.legalFormQuestions}
            render={(q) => <li key={q.text}>{T.questionLine(q.text, q.count, q.mandateIds)}</li>}
          />
        </Group>
      )}
      {s.unscreened > 0 && <p className="box box-warn">{T.unscreenedText(s.unscreened)}</p>}
    </section>
  );
}

function MergeView({
  merge,
  forms,
}: {
  merge: MergeResult;
  forms: ReturnType<typeof effectiveLegalForms>;
}) {
  const { snapshot } = useApp();
  const c = mergeCounts(merge);
  const views = useMemo(
    () => changeViews(merge, snapshot.state?.mandates ?? []),
    [merge, snapshot.state],
  );
  const txt = { active: T.valueActive, inactive: T.valueInactive };
  const val = (
    field: Parameters<typeof fieldValueText>[0],
    v: Parameters<typeof fieldValueText>[1],
  ) => fieldValueText(field, v, forms, txt, formatDateDe) ?? T.valueNone;
  const typeText = (t: string | null) => t ?? T.dutyTypeUnknown;
  return (
    <section data-testid="merge-preview" aria-labelledby="prev-title">
      <h2 id="prev-title">{T.previewTitle}</h2>
      <p className="muted">{T.previewNote}</p>
      <dl className="facts" data-testid="merge-numbers">
        <div>
          <dt>{T.groupAdded}</dt>
          <dd data-testid="m-added">{c.added}</dd>
        </div>
        <div>
          <dt>{T.groupChanged}</dt>
          <dd data-testid="m-changed">{c.changed}</dd>
        </div>
        <div>
          <dt>{T.groupVanished}</dt>
          <dd data-testid="m-vanished">{c.vanished}</dd>
        </div>
        <div>
          <dt>{T.groupNotInScope}</dt>
          <dd data-testid="m-notinscope">{c.notInScope}</dd>
        </div>
        <div>
          <dt>{T.groupNotRead}</dt>
          <dd data-testid="m-notread">{c.notRead}</dd>
        </div>
        <div>
          <dt>{T.groupRejectedNew}</dt>
          <dd data-testid="m-rejectednew">{c.rejectedNew}</dd>
        </div>
        <div>
          <dt>{T.groupInvalid}</dt>
          <dd data-testid="m-invalid">{c.invalid}</dd>
        </div>
        <div>
          <dt>{T.groupConflicts}</dt>
          <dd data-testid="m-conflicts">{c.conflicts}</dd>
        </div>
      </dl>
      <p>{T.unchangedLine(c.unchanged)}</p>
      {c.dutyChanges > 0 && (
        <p role="alert" className="box box-warn" data-testid="duty-banner">
          <strong>{T.dutyChanged}</strong> ({c.dutyChanges})
        </p>
      )}
      {c.added > 0 && (
        <Group title={T.groupAdded} count={c.added} testId="grp-added">
          <MoreList
            items={merge.added}
            render={(m) => (
              <li key={m.id}>
                {m.id} · {m.name}
              </li>
            )}
          />
        </Group>
      )}
      {c.changed > 0 && (
        <Group title={T.groupChanged} count={c.changed} testId="grp-changed" open={c.changed <= 10}>
          <MoreList
            items={views}
            render={({ change, name, retention }) => (
              <li key={change.id} data-testid="change-item">
                <strong>
                  {change.id} · {name}
                </strong>
                {change.effects.length > 0 && (
                  <> ({change.effects.map((e) => T.effects[e] ?? e).join(', ')})</>
                )}
                <ul>
                  {change.fields.map((f) => (
                    <li key={f.field}>
                      {T.fieldLabels[f.field] ?? f.field}: {val(f.field, f.before)} →{' '}
                      {val(f.field, f.after)}
                    </li>
                  ))}
                  {retention && (
                    <li>
                      {T.retentionChange(
                        retention.before ? formatDateDe(retention.before) : T.retentionNone,
                        retention.after ? formatDateDe(retention.after) : T.retentionNone,
                      )}
                    </li>
                  )}
                </ul>
                {change.duties?.changed && (
                  <p className="box box-warn">
                    <strong>{T.dutyChanged}</strong>
                    <br />
                    {T.dutyDetail(
                      typeText(change.duties.oldCheckType),
                      typeText(change.duties.newCheckType),
                      change.duties.oldRegisterLookup,
                      change.duties.newRegisterLookup,
                    )}
                  </p>
                )}
              </li>
            )}
          />
        </Group>
      )}
      {c.vanished > 0 && (
        <Group
          title={T.groupVanished}
          count={c.vanished}
          help={T.groupHelp.vanished}
          testId="grp-vanished"
          open
        >
          <MoreList
            items={merge.vanished}
            render={(m) => (
              <li key={m.id}>
                {m.id} · {m.name}
              </li>
            )}
          />
        </Group>
      )}
      {c.notInScope > 0 && (
        <Group
          title={T.groupNotInScope}
          count={c.notInScope}
          help={T.groupHelp.notInScope}
          testId="grp-notinscope"
        >
          <MoreList
            items={merge.notInScope}
            render={(m) => (
              <li key={m.id}>
                {m.id} · {m.name}
              </li>
            )}
          />
        </Group>
      )}
      {c.notRead > 0 && (
        <Group
          title={T.groupNotRead}
          count={c.notRead}
          help={T.groupHelp.notRead}
          testId="grp-notread"
          open
        >
          <MoreList
            items={merge.notRead}
            render={(m) => (
              <li key={m.id}>
                {m.id} · {m.name}
              </li>
            )}
          />
        </Group>
      )}
      {c.rejectedNew > 0 && (
        <Group
          title={T.groupRejectedNew}
          count={c.rejectedNew}
          help={T.groupHelp.rejectedNew}
          testId="grp-rejectednew"
          open
        >
          <MoreList
            items={merge.rejectedNew}
            render={(r) => (
              <li key={r.id}>
                {r.id} · {r.text}
              </li>
            )}
          />
        </Group>
      )}
      {c.unconfirmed > 0 && (
        <Group
          title={T.groupUnconfirmed}
          count={c.unconfirmed}
          help={T.groupHelp.unconfirmed}
          testId="grp-unconfirmed"
        >
          <MoreList
            items={merge.unconfirmed}
            render={(m) => (
              <li key={m.id}>
                {m.id} · {m.name}
              </li>
            )}
          />
        </Group>
      )}
      {c.invalid > 0 && (
        <Group
          title={T.groupInvalid}
          count={c.invalid}
          help={T.groupHelp.invalid}
          testId="grp-invalid"
          open
        >
          <MoreList
            items={merge.invalid}
            render={(m) => (
              <li key={m.id}>
                {m.id} · {m.name}
              </li>
            )}
          />
        </Group>
      )}
      {c.conflicts > 0 && (
        <Group
          title={T.groupConflicts}
          count={c.conflicts}
          help={T.groupHelp.conflicts}
          testId="grp-conflicts"
          open
        >
          <MoreList items={merge.conflicts} render={(id) => <li key={id}>{id}</li>} />
        </Group>
      )}
      {c.notes > 0 && (
        <Group title={T.groupNotes} count={c.notes} testId="grp-notes" open={c.notes <= 5}>
          <MoreList
            items={merge.notes}
            render={(n, i) => (
              <li key={i}>
                {n.mandateId !== null && <strong>{n.mandateId}: </strong>}
                {n.text}
              </li>
            )}
          />
        </Group>
      )}
    </section>
  );
}

function partyLine(r: PartyRef): string {
  return T.goneLine(
    r.name,
    r.kind === 'gesellschaft' ? T.companyKind : T.personKind,
    r.mandates,
    r.relations
      .slice(0, 3)
      .map((x) => T.goneRelation(x.kind, x.other, x.outgoing))
      .join('; '),
  );
}

/** Round 32: what the import does to the stored relations, by NAMES (who leaves, who comes), not only numbers. */
function RelationsPreview({ view }: { view: Exclude<RelationsView, { kind: 'error' }> }) {
  const p = view.preview;
  const plan = p.plan;
  return (
    <section
      className="box box-warn"
      data-testid={view.kind === 'replace' ? 'relations-replace' : 'relations-update'}
    >
      {view.kind === 'replace' ? (
        <>
          <p>
            <strong>
              {T.relationsReplace(
                p.after.relations,
                p.after.parties,
                p.before
                  ? T.relationsBefore(p.before.relations, p.before.parties)
                  : T.relationsBeforeNone,
              )}
            </strong>
          </p>
          <p>
            {T.relationsAfterOpen(
              p.after.open,
              p.before?.open ?? null,
              p.after.stale,
              p.before?.stale ?? null,
            )}
          </p>
        </>
      ) : (
        <>
          <p data-testid="relations-keep">{T.relationsKept}</p>
          {view.newMandates.length > 0 && (
            <div data-testid="new-no-relations">
              <p>
                <strong>{T.newNoRelationsTitle(view.newMandates.length)}</strong>
              </p>
              <p>{T.newNoRelationsText}</p>
              <MoreList
                items={view.newMandates}
                render={(m) => (
                  <li key={m.id}>
                    {m.id} · {m.name}
                  </li>
                )}
              />
            </div>
          )}
        </>
      )}
      {plan.gone.length > 0 && (
        <div role="alert" data-testid="relations-gone">
          <p>
            <strong>{T.goneTitle(plan.gone.length)}</strong>
          </p>
          <p>{T.goneWarn}</p>
          <MoreList
            items={plan.gone}
            render={(g) => (
              <li key={g.key} data-testid="gone-party">
                {partyLine(g)}
              </li>
            )}
          />
        </div>
      )}
      {view.kind === 'replace' && plan.appeared.length > 0 && (
        <details data-testid="relations-appeared">
          <summary>{T.appearedTitle(plan.appeared.length)}</summary>
          <MoreList
            items={plan.appeared}
            render={(g) => (
              <li key={g.key} data-testid="appeared-party">
                {partyLine(g)}
              </li>
            )}
          />
        </details>
      )}
      {plan.reappeared.length > 0 && (
        <details data-testid="relations-reappeared">
          <summary>{T.reappearedTitle(plan.reappeared.length)}</summary>
          <MoreList items={plan.reappeared} render={(g) => <li key={g.key}>{partyLine(g)}</li>} />
        </details>
      )}
      {p.newlyStale.length > 0 && (
        <details open data-testid="relations-stale">
          <summary>{T.staleTitle(p.newlyStale.length)}</summary>
          <MoreList
            items={p.newlyStale}
            render={(x, i) => <li key={i}>{T.staleLine(x.kind, x.from, x.to)}</li>}
          />
        </details>
      )}
    </section>
  );
}

interface Done {
  mode: ApplyMode;
  info: SaveInfo;
  merge: MergeResult;
  /** The stored relations were replaced in the same save. */
  relations: boolean;
  /** Round 32: no persons file, questions and rejected rows were updated. */
  updated?: boolean;
}

function DoneView({ done, onRestart }: { done: Done; onRestart: () => void }) {
  const c = mergeCounts(done.merge);
  const heading = useRef<HTMLHeadingElement>(null);
  // the page was replaced: put the focus on the result so keyboard and screen reader users are not left on a vanished button
  useEffect(() => heading.current?.focus(), []);
  const rows: [string, number][] =
    done.mode === 'befunde'
      ? [
          [T.doneVanished, c.vanished],
          [T.doneNotRead, c.notRead],
          [T.doneInvalid, c.invalid],
        ]
      : [
          [T.doneAdded, c.added],
          [T.doneChanged, c.changed],
          [T.doneDuties, c.dutyChanges],
          [T.doneVanished, c.vanished],
          [T.doneNotRead, c.notRead],
          [T.doneInvalid, c.invalid],
        ];
  return (
    <section data-testid="import-done" aria-labelledby="done-title">
      <h2 id="done-title" ref={heading} tabIndex={-1} data-testid="done-title">
        {done.mode === 'befunde' ? T.doneIssuesTitle : T.doneTitle}
      </h2>
      <dl className="facts">
        {rows.map(([k, n]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      {done.relations && (
        <p data-testid="done-relations">
          {T.doneRelations}: {T.doneRelationsText}
        </p>
      )}
      {done.updated && (
        <p data-testid="done-relations-updated">
          {T.doneRelationsUpdated}: {T.doneRelationsUpdatedText}
        </p>
      )}
      <p>{T.doneLogged}</p>
      <p>{T.doneToList}</p>
      <button type="button" className="btn btn-primary" onClick={onRestart}>
        {T.restart}
      </button>
    </section>
  );
}

export function ImportPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const [mandates, setMandates] = useState<PickedFile | null>(null);
  const [persons, setPersons] = useState<PickedFile | null>(null);
  const [encoding, setEncoding] = useState<Encoding>('utf-8');
  const [separator, setSeparator] = useState<SeparatorChoice>('auto');
  const [scope, setScope] = useState<MergeScope>('nur-aktive');
  const [merge, setMerge] = useState<MergeResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [readError, setReadError] = useState(false);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const heavy = (mandates?.bytes.length ?? 0) + (persons?.bytes.length ?? 0) > HEAVY_BYTES;
  const compute = (m: PickedFile, st: NonNullable<typeof state>) =>
    runImport({ mandates: m.bytes, persons: persons?.bytes ?? null, encoding, separator }, st);
  // small files: computed while rendering. Big files: after one painted frame (see the effect below).
  const syncRun = useMemo(
    () => (!heavy && mandates && state ? compute(mandates, state) : null),
    // the stored state is read when the preview is computed, not here: a save must not re-read the file
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [heavy, mandates, persons, encoding, separator, state?.riskGroups, state?.legalFormBook],
  );
  const [deferred, setDeferred] = useState<{
    key: unknown[];
    run: ReturnType<typeof runImport>;
  } | null>(null);
  const deferredKey = [
    mandates,
    persons,
    encoding,
    separator,
    state?.riskGroups,
    state?.legalFormBook,
  ];
  useEffect(() => {
    if (!heavy || !mandates || !state) return;
    let cancelled = false;
    void nextFrame().then(() => {
      if (!cancelled) setDeferred({ key: deferredKey, run: compute(mandates, state) });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heavy, mandates, persons, encoding, separator, state?.riskGroups, state?.legalFormBook]);
  const deferredFresh =
    deferred !== null && deferred.key.every((v, i) => Object.is(v, deferredKey[i]));
  const run = heavy ? (deferredFresh ? deferred.run : null) : syncRun;
  const parsing = heavy && mandates !== null && !deferredFresh;
  const relView = useMemo(
    () =>
      state && merge && run?.ok
        ? relationsView(state, run.value, controller.todayKey(), merge)
        : null,
    // computed once per preview: the numbers must not change while the user reads them
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [merge, run],
  );
  if (!state) return null;
  const forms = effectiveLegalForms(state.legalFormBook);

  const reset = () => {
    setMerge(null);
    setConfirmed(false);
    setError(null);
  };
  const choose = (which: 'm' | 'p') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const set = which === 'm' ? setMandates : setPersons;
    setReadError(false);
    setSizeError(null);
    if (!file) {
      set(null);
      reset();
      return;
    }
    // refused on the size alone, before a single byte is read
    if (fileSizeProblem(file.size) !== null) {
      set(null);
      reset();
      setSizeError(T.fileTooLarge(file.name, Math.floor(MAX_IMPORT_BYTES / 1_000_000)));
      return;
    }
    setReading(true);
    try {
      await nextFrame(); // "Wird gelesen …" is painted before the read starts
      const f = await pick(file);
      set(f);
      reset();
    } catch {
      setReadError(true);
    } finally {
      setReading(false);
    }
  };
  const restart = () => {
    setMandates(null);
    setPersons(null);
    setDone(null);
    reset();
  };
  const blocked = importBlock(run?.ok ? run.value : null) !== null;
  const apply = async (mode: ApplyMode) => {
    if (!merge || blocked) return;
    setApplying(true);
    setError(null);
    // the relations of a persons file are replaced in the same save (mandates, relations and log together, or nothing); without a persons
    // file the questions, pending mandates and rejected rows are updated in that save (round 32)
    let snapshot = null;
    let withRelations = true;
    if (mode === 'uebernehmen' && run?.ok) {
      const sn = importSnapshotPlan(run.value, controller.todayKey());
      if (!sn.ok) {
        setApplying(false);
        setError(sn.reason);
        return;
      }
      snapshot = sn.value.snapshot;
      withRelations = sn.value.withRelations;
    }
    const r = await applyImport(controller, merge, mode, snapshot, withRelations);
    setApplying(false);
    if (r.ok)
      setDone({
        mode,
        info: r.value,
        merge,
        relations: snapshot !== null && withRelations,
        updated: snapshot !== null && !withRelations,
      });
    else setError(r.reason);
  };

  const ok = run?.ok ? run.value : null;
  const first = state.mandates.length === 0;

  return (
    <article className="page">
      <h1>{T.title}</h1>
      {/* one live region that is always there: "Wird gelesen …" and the result of the save are read out from here */}
      <p role="status" aria-live="polite" data-testid="import-live" className="live">
        {reading || parsing
          ? T.reading
          : done
            ? `${done.mode === 'befunde' ? T.doneIssuesTitle : T.doneTitle}. ${T.doneText(done.info.generation)}`
            : ''}
      </p>
      <p>{T.intro}</p>
      <p className="box box-info">{T.noFetch}</p>

      {done ? (
        <DoneView done={done} onRestart={restart} />
      ) : (
        <>
          <section aria-labelledby="file-title">
            <h2 id="file-title">{T.stepFile}</h2>
            <label>
              {T.mandatesFile}
              <input
                type="file"
                accept=".csv,.txt,text/csv"
                onChange={choose('m')}
                data-testid="file-mandates"
              />
            </label>
            <p className="muted">
              {mandates ? T.fileChosen(mandates.name, mandates.bytes.length) : T.noFile}
            </p>
            <label>
              {T.personsFile}
              <input
                type="file"
                accept=".csv,.txt,text/csv"
                onChange={choose('p')}
                data-testid="file-persons"
              />
            </label>
            <p className="muted">
              {persons ? T.fileChosen(persons.name, persons.bytes.length) : T.noFile}
            </p>
            {readError && (
              <p role="alert" className="box box-error">
                {T.readFailed}
              </p>
            )}
            {sizeError !== null && (
              <p role="alert" className="box box-error" data-testid="size-error">
                {sizeError}
              </p>
            )}
            <label>
              {T.encodingLabel}
              <select
                value={encoding}
                onChange={(e) => {
                  setEncoding(e.target.value as Encoding);
                  reset();
                }}
                data-testid="encoding"
              >
                {ENCODINGS.map((en) => (
                  <option key={en} value={en}>
                    {en === 'utf-8' ? T.encodingUtf8 : T.encodingAnsi}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">{T.encodingNote}</p>
            <label>
              {T.separatorLabel}
              <select
                value={separator}
                onChange={(e) => {
                  setSeparator(e.target.value as SeparatorChoice);
                  reset();
                }}
                data-testid="separator"
              >
                {SEPARATOR_CHOICES.map((s) => (
                  <option key={s} value={s}>
                    {s === 'auto' ? T.separatorAuto : (T.separatorNames[s] ?? s)}
                  </option>
                ))}
              </select>
            </label>
            {ok &&
              (['mandanten', 'personen'] as const).map((f) => {
                const enc = ok.readAs[f];
                return enc === 'utf-16le' || enc === 'utf-16be' ? (
                  <p key={f} className="muted" data-testid="read-as">
                    {T.readAsUtf16(
                      f === 'mandanten' ? T.fileMandates : T.filePersons,
                      T.utf16Orders[enc] ?? enc,
                    )}
                  </p>
                ) : null;
              })}
            {ok && (
              <p data-testid="separator-detected" className="muted">
                {ok.detectedSeparator
                  ? T.separatorDetected(
                      T.separatorNames[ok.detectedSeparator] ?? ok.detectedSeparator,
                    )
                  : T.separatorNone}
              </p>
            )}
          </section>

          {run && !run.ok && (
            <p role="alert" className="box box-error" data-testid="run-error">
              <strong>{T.readFailed}:</strong> {errorText(run.error)}
            </p>
          )}
          {ok && <ResultView run={ok} />}

          {ok && !ok.result.empty && (
            <section aria-labelledby="scope-title">
              <h2 id="scope-title">{T.stepScope}</h2>
              <fieldset>
                <legend>{T.scopeTitle}</legend>
                <label className="radio">
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === 'nur-aktive'}
                    onChange={() => {
                      setScope('nur-aktive');
                      reset();
                    }}
                    data-testid="scope-active"
                  />
                  {T.scopeOnlyActive}
                </label>
                <p className="muted">{T.scopeOnlyActiveHelp}</p>
                <label className="radio">
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === 'vollstaendig'}
                    onChange={() => {
                      setScope('vollstaendig');
                      reset();
                    }}
                    data-testid="scope-all"
                  />
                  {T.scopeAll}
                </label>
                <p className="muted">{T.scopeAllHelp}</p>
              </fieldset>
              <button
                type="button"
                className="btn btn-primary"
                data-testid="preview-button"
                onClick={() => {
                  setMerge(previewMerge(state, ok.result, scope));
                  setConfirmed(false);
                  setError(null);
                }}
              >
                {T.previewButton}
              </button>
            </section>
          )}

          {ok && merge && (
            <>
              <h2>{T.stepPreview}</h2>
              {first && (
                <p className="box box-warn" data-testid="first-import">
                  <strong>{T.firstImportTitle}.</strong> {T.firstImportText}
                </p>
              )}
              <MergeView merge={merge} forms={forms} />
              {relView !== null && relView.kind === 'error' && (
                <p role="alert" className="box box-error" data-testid="relations-error">
                  {APPLY_ERROR_TEXTS[relView.reason] ?? IMPORT_REASON_TEXTS[relView.reason]}
                </p>
              )}
              {relView !== null && relView.kind !== 'error' && <RelationsPreview view={relView} />}
              {error !== null && (
                <p role="alert" className="box box-error" data-testid="apply-error">
                  <strong>{T.applyFailed}:</strong>{' '}
                  {APPLY_ERROR_TEXTS[error] ?? IMPORT_REASON_TEXTS[error]}
                </p>
              )}
              {merge.conflicts.length > 0 && <p role="alert">{T.applyBlockedConflicts}</p>}
              {blocked && (
                <p role="alert" className="box box-error" data-testid="apply-blocked">
                  {T.mojibakeBlocked}
                </p>
              )}
              <label className="radio">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  data-testid="confirm"
                />
                {T.confirmLabel}
              </label>
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="apply-button"
                  disabled={
                    !confirmed ||
                    applying ||
                    blocked ||
                    merge.conflicts.length > 0 ||
                    relView?.kind === 'error'
                  }
                  onClick={() => void apply('uebernehmen')}
                >
                  {applying ? T.applying : T.applyButton}
                </button>
                {merge.conflicts.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    data-testid="issues-button"
                    disabled={!confirmed || applying || blocked}
                    onClick={() => void apply('befunde')}
                  >
                    {T.issuesButton}
                  </button>
                )}
              </div>
            </>
          )}
          {ok?.result.empty && <p>{T.applyBlockedEmpty}</p>}
        </>
      )}
      <p className="muted">{NAV_TEXTS.pages.import}</p>
    </article>
  );
}
