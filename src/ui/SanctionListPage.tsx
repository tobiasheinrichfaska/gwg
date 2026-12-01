// "Prüfung > Sanktionsliste": choose the list file, read it with progress, see what was read (and what was NOT), try a name (the self-test), store the list,
// remove it. Thin: reading, indexing, storing and the comparison are src/logic/ (sanctionList, sanctionIndex, sanctionStore); nothing goes over the network.
import { useRef, useState } from 'react';
import {
  LIST_FORMATS,
  MAX_SANCTION_FILE_BYTES,
  SANCTION_LIST_MAX_AGE_DAYS,
  buildSanctionIndex,
  cleanBirth,
  listAgeDays,
  probeName,
  type ListFormat,
  type ParsedList,
  type Reason,
  type SanctionHit,
  type SanctionIndex,
} from '../logic/index.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { CHECK_UI as C, SANCTION_UI as S, formatDateDe, showControls as sc } from './texts.ts';
import { useSanctionList } from './useSanctionList.ts';
import {
  listSizeProblem,
  metaOf,
  readListBytes,
  removeListFlow,
  saveListFlow,
  type ReadProblem,
} from './viewmodel/sanctionFlow.ts';

interface ReadState {
  parsed: ParsedList;
  hash: string;
  fileName: string;
}

export function HitLine({ h }: { h: SanctionHit }) {
  return (
    <li data-testid="probe-hit" data-cls={h.cls} data-entry={h.entry.id}>
      <strong>{C.cls[h.cls]}</strong>
      {h.weak && <> · {C.weakBadge}</>} · {C.entryTitle(h.entry.id)} ·{' '}
      {C.matchedOn(sc(h.matchedName))} · {C.similarity(h.similarity, h.via, sc(h.matchedName))} ·{' '}
      {C.birthLine(h.birth)}
    </li>
  );
}

function Probe({ index }: { index: SanctionIndex | null }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'person' | 'gesellschaft'>('person');
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ comparable: boolean; hits: SanctionHit[] } | null>(null);
  const birthOk = birth.trim() === '' || cleanBirth(birth) !== null;
  const run = async () => {
    if (!index || name.trim() === '' || !birthOk || busy) return;
    setBusy(true);
    setOut(
      await probeName(index, { name, kind, birth: birth.trim() === '' ? null : cleanBirth(birth) }),
    );
    setBusy(false);
  };
  return (
    <section aria-labelledby="probe-title" data-testid="probe">
      <h2 id="probe-title">{S.probeTitle}</h2>
      <p>{S.probeText}</p>
      {index === null ? (
        <p className="muted">{S.probeNeedList}</p>
      ) : (
        <>
          <div className="controls">
            <label>
              {S.probeName}
              <input
                type="text"
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                data-testid="probe-name"
              />
            </label>
            <label>
              {S.probeKind}
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'person' | 'gesellschaft')}
                data-testid="probe-kind"
              >
                <option value="person">{S.kindPerson}</option>
                <option value="gesellschaft">{S.kindCompany}</option>
              </select>
            </label>
            <label>
              {S.probeBirth}
              <input
                type="text"
                value={birth}
                maxLength={10}
                onChange={(e) => setBirth(e.target.value)}
                data-testid="probe-birth"
              />
            </label>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || name.trim() === '' || !birthOk}
            onClick={() => void run()}
            data-testid="probe-run"
          >
            {busy ? S.probing : S.probeButton}
          </button>
          <div role="status" aria-live="polite" data-testid="probe-result">
            {out !== null &&
              (!out.comparable ? (
                <p className="box box-warn">{S.probeNotComparable}</p>
              ) : out.hits.length === 0 ? (
                <p>{S.probeNone}</p>
              ) : (
                <>
                  <p>{S.probeHits(out.hits.length)}</p>
                  <ul>
                    {out.hits.slice(0, 20).map((h) => (
                      <HitLine key={h.entry.id} h={h} />
                    ))}
                  </ul>
                </>
              ))}
          </div>
        </>
      )}
    </section>
  );
}

export function SanctionListPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const list = useSanctionList();
  const [format, setFormat] = useState<ListFormat | 'auto'>('auto');
  const [reading, setReading] = useState<string | null>(null);
  const [read, setRead] = useState<ReadState | null>(null);
  const [problem, setProblem] = useState<{
    p: ReadProblem;
    line?: number | undefined;
    name: string;
  } | null>(null);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [readIndex, setReadIndex] = useState<{ hash: string; index: SanctionIndex } | null>(null);
  const [indexing, setIndexing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!state) return null;
  const meta = state.sanctions.list;

  const onFile = async (file: File | undefined) => {
    setNote(null);
    setProblem(null);
    setSizeError(null);
    setRead(null);
    setReadIndex(null);
    if (!file) return;
    if (listSizeProblem(file.size) !== null) {
      setSizeError(S.tooLarge(file.name, Math.floor(MAX_SANCTION_FILE_BYTES / 1_000_000)));
      return;
    }
    setReading(file.name);
    await new Promise((r) => setTimeout(r, 0));
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await readListBytes(bytes, file.name, format);
    setReading(null);
    if (!r.ok) setProblem({ p: r.problem, line: r.line, name: file.name });
    else {
      setRead({ parsed: r.parsed, hash: r.hash, fileName: r.fileName });
      setIndexing(true);
      const index = await buildSanctionIndex(r.parsed.entries);
      setIndexing(false);
      setReadIndex({ hash: r.hash, index });
    }
  };

  const doSave = async () => {
    if (!read || saving) return;
    setSaving(true);
    setNote(null);
    const m = metaOf(read.parsed, read.fileName, read.hash, today);
    const r = await saveListFlow(controller, read.parsed, m);
    setSaving(false);
    if (r.ok) {
      setNote({ ok: true, text: S.saved(m.entryCount, r.value.info.generation) });
      setRead(null);
      setReadIndex(null);
      if (fileRef.current) fileRef.current.value = '';
    } else setNote({ ok: false, text: `${S.saveFailed}: ${editErrorText(r.reason as Reason)}` });
  };

  const doRemove = async () => {
    setConfirmRemove(false);
    const r = await removeListFlow(controller);
    setNote(r.ok ? { ok: true, text: S.removed } : { ok: false, text: editErrorText(r.reason) });
  };

  const age = meta ? listAgeDays(meta, today) : 0;
  const probeSource = read !== null ? (readIndex?.index ?? null) : (list.loaded?.index ?? null);

  return (
    <article className="page">
      <h1>{S.title}</h1>
      <p>{S.intro}</p>
      <section
        className="box box-warn"
        data-testid="list-format-warning"
        aria-labelledby="fmt-warn"
      >
        <h2 id="fmt-warn">{S.formatWarningTitle}</h2>
        <p>{S.formatWarning}</p>
        <p>{S.trialNeed}</p>
      </section>

      <section aria-labelledby="stored-title" data-testid="list-stored">
        <h2 id="stored-title">{S.storedTitle}</h2>
        {meta === null ? (
          <p data-testid="list-none">{S.none}</p>
        ) : (
          <>
            <p data-testid="list-stored-line">{S.stored(meta)}</p>
            <p className="muted">{S.age(age, SANCTION_LIST_MAX_AGE_DAYS)}</p>
            {age > SANCTION_LIST_MAX_AGE_DAYS && (
              <p className="box box-warn" data-testid="list-old">
                {S.old}
              </p>
            )}
            <p className="muted" data-testid="list-hash">
              {S.storedHash(meta.hash)}
            </p>
            {list.progress !== null && (
              <p role="status" data-testid="list-loading">
                {S.loadingStored(list.progress)}
              </p>
            )}
            {list.missing && (
              <p role="alert" className="box box-warn" data-testid="list-missing">
                {S.listMissing}
              </p>
            )}
            {list.error !== null && (
              <p role="alert" className="box box-error" data-testid="list-load-error">
                {S.loadFailed}: {editErrorText(list.error)}{' '}
                <button type="button" className="btn" onClick={list.reload}>
                  {S.retry}
                </button>
              </p>
            )}
            {!confirmRemove ? (
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmRemove(true)}
                data-testid="list-remove"
              >
                {S.removeButton}
              </button>
            ) : (
              <div data-testid="list-remove-confirm">
                <p className="box box-warn">{S.removeText}</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void doRemove()}
                  data-testid="list-remove-yes"
                >
                  {S.removeConfirm}
                </button>
                <button type="button" className="btn" onClick={() => setConfirmRemove(false)}>
                  {S.cancel}
                </button>
              </div>
            )}
          </>
        )}
        <p className="muted">{S.backupNote}</p>
      </section>

      <section aria-labelledby="load-title">
        <h2 id="load-title">{S.fileLabel}</h2>
        <div className="controls">
          <label>
            {S.formatLabel}
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ListFormat | 'auto')}
              data-testid="list-format"
            >
              {(['auto', ...LIST_FORMATS] as const).map((f) => (
                <option key={f} value={f}>
                  {S.formats[f]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {S.fileLabel}
            <input
              ref={fileRef}
              type="file"
              accept=".xml,.csv,.json,.jsonl,.txt"
              onChange={(e) => void onFile(e.target.files?.[0])}
              data-testid="list-file"
            />
          </label>
        </div>
        <p className="muted">{S.ownFormatHelp}</p>
        <p role="status" aria-live="polite" data-testid="list-reading" className="live">
          {reading !== null ? S.reading(reading) : ''}
        </p>
        {sizeError !== null && (
          <p role="alert" className="box box-error" data-testid="list-size-error">
            {sizeError}
          </p>
        )}
        {problem !== null && (
          <p
            role="alert"
            className="box box-error"
            data-testid="list-problem"
            data-problem={problem.p}
          >
            {problem.name}: {S.problems[problem.p] ?? problem.p}{' '}
            {problem.line ? S.problemAt(problem.line) : ''}
          </p>
        )}
        {read !== null && (
          <section aria-labelledby="res-title" data-testid="list-result">
            <h3 id="res-title">{S.resultTitle}</h3>
            <p className="box box-warn" data-testid="list-result-warning">
              {S.formatWarning}
            </p>
            <ul className="facts-list">
              <li data-testid="res-format">{S.formats[read.parsed.format]}</li>
              <li data-testid="res-entries">{S.entries(read.parsed.entries.length)}</li>
              <li data-testid="res-kinds">
                {S.kinds(
                  read.parsed.kinds.person,
                  read.parsed.kinds.gesellschaft,
                  read.parsed.kinds.unbekannt,
                )}
              </li>
              <li data-testid="res-rejected">{S.rejected(read.parsed.rejectedCount)}</li>
              <li data-testid="res-date">{S.listDate(read.parsed.listDate)}</li>
              <li className="muted">{S.storedHash(read.hash)}</li>
            </ul>
            {(read.parsed.droppedNames > 0 || read.parsed.droppedBirths > 0) && (
              <p className="box box-warn" data-testid="res-dropped">
                {S.dropped(read.parsed.droppedNames, read.parsed.droppedBirths)}
              </p>
            )}
            {read.parsed.idless > 0 && (
              <p className="box box-warn">{S.idless(read.parsed.idless)}</p>
            )}
            {read.parsed.unknownEntities > 0 && (
              <p className="muted">{S.unknownEntities(read.parsed.unknownEntities)}</p>
            )}
            {read.parsed.rejected.length > 0 && (
              <details data-testid="res-rejected-list">
                <summary>{S.rejectedTitle}</summary>
                <ul>
                  {read.parsed.rejected.slice(0, 20).map((x, i) => (
                    <li key={i}>
                      {S.rejectedLine(x.at, S.rejectReasons[x.reason] ?? x.reason, sc(x.sample))}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <h3>{S.saveTitle}</h3>
            <p>{S.saveText}</p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || read.parsed.entries.length === 0}
              onClick={() => void doSave()}
              data-testid="list-save"
            >
              {saving ? S.saving : S.saveButton}
            </button>
          </section>
        )}
        <p
          role="status"
          aria-live="polite"
          data-testid="list-note"
          className={note && !note.ok ? 'box box-error' : 'live'}
        >
          {note?.text ?? ''}
        </p>
      </section>

      {indexing && (
        <p role="status" data-testid="probe-preparing">
          {S.probePreparing}
        </p>
      )}
      <Probe index={probeSource} />
      <p className="muted">
        {S.listDate(meta?.listDate ?? null)}
        {meta ? ` · ${formatDateDe(meta.importedOn)}` : ''}
      </p>
    </article>
  );
}
