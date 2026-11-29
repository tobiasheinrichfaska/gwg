// "Mandanten > Import": choose a CSV file, read it, see in plain words what was read, compare it with the stored stand,
// check the preview, confirm, save. The rules live in src/logic/ and the chain in `viewmodel/importFlow.ts`; this file draws.
import { useMemo, useState, type ReactNode } from 'react';
import {
  effectiveLegalForms,
  type ImportResult,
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
  mergeCounts,
  previewMerge,
  rejectedPage,
  runImport,
  summarizeImport,
  type ApplyMode,
  type Encoding,
  type ImportRun,
  type ImportRunError,
  type SeparatorChoice,
} from './viewmodel/importFlow.ts';

const PAGE = 20;

interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

async function pick(file: File | undefined): Promise<PickedFile | null> {
  if (!file) return null;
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
        <p key={w.file} role="alert" className="box box-warn">
          {T.looksUtf8(w.file === 'mandanten' ? T.fileMandates : T.filePersons)}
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

interface Done {
  mode: ApplyMode;
  info: SaveInfo;
  merge: MergeResult;
}

function DoneView({ done, onRestart }: { done: Done; onRestart: () => void }) {
  const c = mergeCounts(done.merge);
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
      <h2 id="done-title">{done.mode === 'befunde' ? T.doneIssuesTitle : T.doneTitle}</h2>
      <p role="status" className="box box-info">
        {T.doneText(done.info.generation)}
      </p>
      <dl className="facts">
        {rows.map(([k, n]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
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

  const run = useMemo(
    () =>
      mandates && state
        ? runImport(
            { mandates: mandates.bytes, persons: persons?.bytes ?? null, encoding, separator },
            state,
          )
        : null,
    // the stored state is read when the preview is computed, not here: a save must not re-read the file
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mandates, persons, encoding, separator, state?.riskGroups, state?.legalFormBook],
  );
  if (!state) return null;
  const forms = effectiveLegalForms(state.legalFormBook);

  const reset = () => {
    setMerge(null);
    setConfirmed(false);
    setError(null);
  };
  const choose = (which: 'm' | 'p') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      const f = await pick(e.target.files?.[0]);
      setReadError(false);
      if (which === 'm') setMandates(f);
      else setPersons(f);
      reset();
    } catch {
      setReadError(true);
    }
  };
  const restart = () => {
    setMandates(null);
    setPersons(null);
    setDone(null);
    reset();
  };
  const apply = async (mode: ApplyMode) => {
    if (!merge) return;
    setApplying(true);
    setError(null);
    const r = await applyImport(controller, merge, mode);
    setApplying(false);
    if (r.ok) setDone({ mode, info: r.value, merge });
    else setError(r.reason);
  };

  const ok = run?.ok ? run.value : null;
  const first = state.mandates.length === 0;

  return (
    <article className="page">
      <h1>{T.title}</h1>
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
              {error !== null && (
                <p role="alert" className="box box-error" data-testid="apply-error">
                  <strong>{T.applyFailed}:</strong>{' '}
                  {APPLY_ERROR_TEXTS[error] ?? IMPORT_REASON_TEXTS[error]}
                </p>
              )}
              {merge.conflicts.length > 0 && <p role="alert">{T.applyBlockedConflicts}</p>}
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
                  disabled={!confirmed || applying || merge.conflicts.length > 0}
                  onClick={() => void apply('uebernehmen')}
                >
                  {applying ? T.applying : T.applyButton}
                </button>
                {merge.conflicts.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    data-testid="issues-button"
                    disabled={!confirmed || applying}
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
