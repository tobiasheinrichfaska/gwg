// "Prüfung > Abgleich": compares every screening target with the stored sanctions list (in slices, with progress and abort) and lists the hits, red before
// yellow, open before decided. Each hit is a card with the party on the left and the list entry on the right (one under the other on a narrow screen), the
// similarity and the reason, and the actions with a mandatory reason. Thin: every rule is in src/logic/ (sanctionIndex, sanctionDecisions).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  CLARIFY_PAGE_SIZE,
  SANCTION_DECISIONS,
  SANCTION_EXCLUSIONS,
  openSanctionCounts,
  sanctionTargetsOf,
  type AbortFlag,
  type Reason,
  type SanctionDecisionKind,
  type SanctionExclusion,
} from '../logic/index.ts';
import {
  clarifyDraftCount,
  clearClarifyDrafts,
  getClarifyDraft,
  setClarifyDraft,
} from './clarifyDrafts.ts';
import { editErrorText } from './editText.ts';
import { getLastResult, subscribeSession } from './sanctionSession.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { CHECK_UI as C, SANCTION_UI as S, listBirthText, showControls as sc } from './texts.ts';
import { useSanctionList } from './useSanctionList.ts';
import { pageCount, pageOf } from './viewmodel/clarifyList.ts';
import { reasonOk } from './viewmodel/clarifyFlow.ts';
import { claimOutcome } from './viewmodel/sanctionClaim.ts';
import {
  HIT_FILTERS,
  hitCounts,
  hitRows,
  queryHits,
  type HitFilter,
  type HitRow,
} from './viewmodel/sanctionHits.ts';
import { decideFlow, runFlow, withdrawFlow } from './viewmodel/sanctionFlow.ts';
import type { LoadedList } from './sanctionSession.ts';

function Side({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="side">
      <h4>{title}</h4>
      {children}
    </div>
  );
}

function DecisionPanel({
  row,
  kind,
  loaded,
  onDone,
  onCancel,
}: {
  row: HitRow;
  kind: SanctionDecisionKind;
  loaded: LoadedList;
  onDone: (what: string, generation: number) => void;
  onCancel: () => void;
}) {
  const { controller } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const draftKey = `sanction|${row.id}|${kind}`;
  const [reason, setReasonState] = useState(() => getClarifyDraft(draftKey));
  const [exclusion, setExclusion] = useState<SanctionExclusion | ''>('');
  const [red, setRed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const isRed = row.hit.cls === 'rot';
  const needsRed = kind === 'falschtreffer' && isRed;
  const setReason = (t: string) => {
    setReasonState(t);
    setClarifyDraft(draftKey, t);
    setError(null);
  };
  const canSave =
    reasonOk(reason) &&
    !saving &&
    (kind !== 'falschtreffer' || exclusion !== '') &&
    (!needsRed || red);
  const run = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const r = await decideFlow(controller, loaded, row.hit, {
      decision: kind,
      exclusion: kind === 'falschtreffer' ? (exclusion as SanctionExclusion) : null,
      reason,
      redConfirmed: red,
    });
    setSaving(false);
    if (r.ok) {
      setClarifyDraft(draftKey, '');
      onDone(C.actions[kind] ?? kind, r.value.generation);
    } else setError(r.reason);
  };
  return (
    <section className="rpanel" data-testid="decision-panel" aria-labelledby={`dp-${kind}`}>
      <h4 id={`dp-${kind}`} ref={heading} tabIndex={-1} data-testid="decision-title">
        {C.formTitle(C.actions[kind] ?? kind)}
      </h4>
      {kind === 'falschtreffer' && (
        <label>
          {C.exclusionLabel}
          <select
            value={exclusion}
            onChange={(e) => setExclusion(e.target.value as SanctionExclusion | '')}
            data-testid="decision-exclusion"
          >
            <option value="">–</option>
            {SANCTION_EXCLUSIONS.map((x) => (
              <option key={x} value={x}>
                {C.exclusions[x]}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === 'bestaetigt' && (
        <p className="box box-warn" data-testid="confirmed-notice">
          {C.confirmedNotice}
        </p>
      )}
      <label>
        {C.reasonLabel}
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          data-testid="decision-reason"
        />
      </label>
      {needsRed && (
        <>
          <p className="box box-warn">{C.redNeeds}</p>
          <label className="check">
            <input
              type="checkbox"
              checked={red}
              onChange={(e) => setRed(e.target.checked)}
              data-testid="decision-red"
            />
            {C.redConfirm}
          </label>
        </>
      )}
      <p className="muted">{C.draftNote}</p>
      {error !== null && (
        <p role="alert" className="box box-error" data-testid="decision-error" data-reason={error}>
          <strong>{C.failed}:</strong> {editErrorText(error)}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => void run()}
          data-testid="decision-save"
        >
          {saving ? C.saving : C.save}
        </button>
        <button type="button" className="btn" onClick={onCancel} data-testid="decision-cancel">
          {C.cancel}
        </button>
      </div>
    </section>
  );
}

function WithdrawPanel({
  row,
  onDone,
  onCancel,
}: {
  row: HitRow;
  onDone: (name: string) => void;
  onCancel: () => void;
}) {
  const { controller } = useApp();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<Reason | null>(null);
  const run = async () => {
    const r = await withdrawFlow(controller, row.id, reason);
    if (r.ok) onDone(row.hit.target.name);
    else setError(r.reason);
  };
  return (
    <section className="rpanel" data-testid="withdraw-panel">
      <label>
        {C.withdrawReason}
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          data-testid="withdraw-reason"
        />
      </label>
      {error !== null && (
        <p role="alert" className="box box-error">
          {editErrorText(error)}
        </p>
      )}
      <button
        type="button"
        className="btn btn-primary"
        disabled={!reasonOk(reason)}
        onClick={() => void run()}
        data-testid="withdraw-save"
      >
        {C.withdrawSave}
      </button>
      <button type="button" className="btn" onClick={onCancel}>
        {C.cancel}
      </button>
    </section>
  );
}

function HitCard({
  row,
  loaded,
  onSaved,
  onWithdrawn,
}: {
  row: HitRow;
  loaded: LoadedList;
  onSaved: (what: string, name: string, generation: number) => void;
  onWithdrawn: (name: string) => void;
}) {
  const h = row.hit;
  const [panel, setPanel] = useState<SanctionDecisionKind | 'withdraw' | null>(null);
  const decided = row.status === 'falschtreffer' || row.status === 'bestaetigt';
  const otherNames = h.entry.names.filter((n) => n !== h.matchedName);
  return (
    <li
      className="rcard hit"
      data-testid="hit-card"
      data-cls={h.cls}
      data-weak={h.weak ? 'ja' : 'nein'}
      data-status={row.status}
      data-target={h.target.name}
      data-entry={h.entry.id}
    >
      <p className="rcard-title">
        <span className={`badge cls-${h.cls}`} data-testid="hit-cls">
          {C.cls[h.cls]}
        </span>{' '}
        {h.weak && (
          <>
            <span className="badge" data-testid="hit-weak">
              {C.weakBadge}
            </span>{' '}
          </>
        )}
        {C.status[row.status]}
      </p>
      <div className="sides">
        <Side title={C.left}>
          <p data-testid="hit-target-name">
            <strong>{sc(h.target.name)}</strong>
          </p>
          <p className="muted">
            {h.target.kind === 'gesellschaft' ? S.kindCompany : S.kindPerson},{' '}
            {C.born(h.target.birth)}
          </p>
        </Side>
        <Side title={C.right}>
          <p data-testid="hit-entry-name">
            <strong>{C.entryTitle(h.entry.id)}</strong>
          </p>
          <p data-testid="hit-matched-name">{C.matchedOn(sc(h.matchedName))}</p>
          <p className="muted">
            {C.entryKinds[h.entry.kind]},{' '}
            {h.entry.births.length > 0
              ? C.born(h.entry.births.map(listBirthText).join(', '))
              : C.born(null)}
          </p>
          {otherNames.length > 0 && (
            <details data-testid="hit-aliases">
              <summary>{C.otherAliases(otherNames.length)}</summary>
              <ul>
                {otherNames.map((n, i) => (
                  <li key={i}>{sc(n)}</li>
                ))}
              </ul>
            </details>
          )}
          {C.source(h.entry.source, h.entry.program) !== '' && (
            <p className="muted">{C.source(h.entry.source, h.entry.program)}</p>
          )}
        </Side>
      </div>
      <p data-testid="hit-similarity">{C.similarity(h.similarity, h.via, sc(h.matchedName))}</p>
      <p data-testid="hit-birth">{C.birthLine(h.birth)}</p>
      <p className="muted">{C.clsExplain[h.cls]}</p>
      {h.weak && <p className="muted">{C.weakExplain}</p>}
      {h.kindMismatch && <p className="muted">{C.kindMismatch}</p>}
      {row.status === 'veraltet' && <p className="box box-warn">{C.staleNote}</p>}
      {row.decision !== null && row.status !== 'veraltet' && (
        <p data-testid="hit-decided">
          {C.decidedLine(
            row.decision.decidedOn,
            row.decision.reason,
            row.decision.exclusion
              ? (C.exclusions[row.decision.exclusion] ?? row.decision.exclusion)
              : null,
          )}
        </p>
      )}
      {row.status === 'bestaetigt' && <p className="box box-warn">{C.confirmedNotice}</p>}
      {panel === null && (
        <div className="actions">
          {decided ? (
            <button
              type="button"
              className="btn"
              onClick={() => setPanel('withdraw')}
              data-testid="hit-withdraw"
            >
              {C.withdraw}
            </button>
          ) : (
            SANCTION_DECISIONS.map((k) => (
              <button
                key={k}
                type="button"
                className="btn"
                aria-label={C.openAction(C.actions[k] ?? k, h.target.name)}
                onClick={() => setPanel(k)}
                data-testid={`hit-${k}`}
              >
                {C.actions[k]}
              </button>
            ))
          )}
        </div>
      )}
      {panel === 'withdraw' && (
        <WithdrawPanel
          row={row}
          onDone={(n) => {
            setPanel(null);
            onWithdrawn(n);
          }}
          onCancel={() => setPanel(null)}
        />
      )}
      {panel !== null && panel !== 'withdraw' && (
        <DecisionPanel
          row={row}
          kind={panel}
          loaded={loaded}
          onDone={(what, g) => {
            setPanel(null);
            onSaved(what, h.target.name, g);
          }}
          onCancel={() => setPanel(null)}
        />
      )}
    </li>
  );
}

export function CheckPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  useToday(controller.todayKey);
  const list = useSanctionList();
  const last = useSyncExternalStore(subscribeSession, getLastResult, getLastResult);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortFlag>({ aborted: false });
  const [note, setNote] = useState<string | null>(null);
  const [filter, setFilter] = useState<HitFilter>('offen');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [running, setRunning] = useState(false);
  const [recordError, setRecordError] = useState<Reason | null>(null);
  const rows = useMemo(
    () => (state && last ? hitRows(state, last.result.hits) : []),
    [state, last],
  );
  if (!state) return null;
  const meta = state.sanctions.list;
  const targets = sanctionTargetsOf(state);
  const loaded = list.loaded;
  const counts = hitCounts(rows);
  const shownRows = queryHits(rows, filter, search);
  const pages = pageCount(shownRows.length, CLARIFY_PAGE_SIZE);
  const p = Math.min(page, pages - 1);
  const visible = pageOf(shownRows, p, CLARIFY_PAGE_SIZE);
  const open = openSanctionCounts(state.sanctions);

  const start = async () => {
    if (!loaded || running) return;
    abort.current = { aborted: false };
    setRunning(true);
    setNote(null);
    setRecordError(null);
    setProgress({ done: 0, total: targets.targets.length });
    const out = await runFlow(controller, state, loaded, {
      onProgress: (done, total) => setProgress({ done, total }),
      signal: abort.current,
    });
    setRunning(false);
    setProgress(null);
    setRecordError(out.recordError);
    setPage(0);
  };

  const result = last?.result ?? null;
  const limited = result !== null ? result.counts.notComparable + targets.notScreened : 0;
  const claim = claimOutcome({
    state,
    today: controller.todayKey(),
    result,
    resultListHash: last?.listHash ?? null,
    recorded: last?.recorded ?? false,
    loadedHash: loaded?.hash ?? null,
  });
  const claimNone = claim.claim;
  const claimReasons = claim.blockers.filter((x) => x.code !== 'hits');

  return (
    <article className="page">
      <h1>{C.title}</h1>
      <p>{C.intro}</p>
      <p className="box box-warn" data-testid="check-format-warning">
        {C.formatWarning}
      </p>
      {meta === null ? (
        <section className="box box-info" data-testid="check-nolist">
          <h2>{C.noListTitle}</h2>
          <p>{C.noList}</p>
        </section>
      ) : (
        <>
          <p data-testid="check-stand">
            {C.stand(
              meta.entryCount,
              loaded?.index.names.length ?? 0,
              meta.listDate,
              meta.importedOn,
            )}
          </p>
          {list.progress !== null && (
            <p role="status" data-testid="check-loading">
              {C.loading(list.progress)}
            </p>
          )}
          {list.missing && (
            <p role="alert" className="box box-warn" data-testid="check-list-missing">
              {S.listMissing}
            </p>
          )}
          {list.error !== null && (
            <p role="alert" className="box box-error" data-testid="check-load-error">
              {C.loadFailed}: {editErrorText(list.error)}{' '}
              <button type="button" className="btn" onClick={list.reload}>
                {S.retry}
              </button>
            </p>
          )}
          <p data-testid="check-targets">{C.targets(targets.targets.length)}</p>
          {state.sanctions.lastRun === null ? (
            <p className="muted" data-testid="check-lastrun">
              {C.neverRun}
            </p>
          ) : (
            <p className="muted" data-testid="check-lastrun">
              {C.lastRun(
                state.sanctions.lastRun.ranOn,
                state.sanctions.lastRun.listDate,
                state.sanctions.lastRun.red,
                state.sanctions.lastRun.yellow,
                open.open + open.deferred,
              )}
            </p>
          )}
          <div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={loaded === null || running || targets.targets.length === 0}
              onClick={() => void start()}
              data-testid="check-run"
            >
              {C.runButton}
            </button>
            {running && (
              <button
                type="button"
                className="btn"
                onClick={() => (abort.current.aborted = true)}
                data-testid="check-abort"
              >
                {C.abortButton}
              </button>
            )}
          </div>
          <p role="status" aria-live="polite" data-testid="check-progress" className="live">
            {progress ? C.running(progress.done, progress.total) : ''}
          </p>
        </>
      )}

      {result !== null && last !== null && (
        <section
          aria-labelledby="check-result-title"
          data-testid="check-result"
          data-complete={result.complete ? 'yes' : 'no'}
        >
          <h2 id="check-result-title">{C.resultTitle}</h2>
          {result.aborted && (
            <p className="box box-warn" data-testid="check-aborted">
              {C.aborted}
            </p>
          )}
          {result.truncated && <p className="box box-warn">{C.truncated}</p>}
          <p data-testid="check-counts">{C.counts(result.counts)}</p>
          <p className="muted">{C.duration(result.durationMs)}</p>
          {result.complete &&
            (last.recorded ? (
              <p className="muted" data-testid="check-recorded">
                {C.recorded}
              </p>
            ) : (
              <p role="alert" className="box box-error">
                {C.notRecorded}
                {recordError ? `: ${editErrorText(recordError)}` : ''}
              </p>
            ))}
          {result.counts.notComparable > 0 && (
            <p className="box box-warn" data-testid="check-notcomparable">
              {C.notComparable(result.counts.notComparable)}{' '}
              {result.notComparable
                .slice(0, 5)
                .map((t) => t.name || '(leer)')
                .join('; ')}
            </p>
          )}
          {targets.notScreened > 0 && (
            <p className="box box-warn" data-testid="check-notscreened">
              {C.notScreened(targets.notScreened)}
            </p>
          )}
          {result.hits.length > 0 && targets.endedNotScreened > 0 && (
            <p className="box box-info" data-testid="check-ended-skipped">
              {C.endedSkipped(targets.endedNotScreened)}
            </p>
          )}
          {limited > 0 && (
            <p className="box box-warn" data-testid="check-limited">
              {C.limited(limited)}
            </p>
          )}
          {!result.complete && <p className="box box-warn">{C.limitedIncomplete}</p>}
          {result.hits.length === 0 && (
            <div
              data-testid="check-nohits"
              data-claim={claimNone ? 'full' : 'limited'}
              className={claimNone ? 'box box-info' : 'box box-warn'}
            >
              {claimNone ? (
                <>
                  <p>{C.noHitsOnly}</p>
                  {targets.endedNotScreened > 0 && (
                    <p data-testid="check-ended-skipped">
                      {C.endedSkipped(targets.endedNotScreened)}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p>{C.noHits}</p>
                  <p>
                    <strong>{C.claimNoBox}</strong>
                  </p>
                  {targets.endedNotScreened > 0 && (
                    <p data-testid="check-ended-skipped">
                      {C.endedSkipped(targets.endedNotScreened)}
                    </p>
                  )}
                  <ul data-testid="check-claim-reasons">
                    {claimReasons.map((x) => (
                      <li key={x.code} data-reason={x.code}>
                        {C.claimBlocked(x.code, x.count)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </section>
      )}
      {result === null && state.sanctions.lastRun !== null && (
        <p className="muted">{C.afterReload}</p>
      )}

      {result !== null && rows.length > 0 && loaded !== null && (
        <>
          <div className="controls">
            <label>
              {C.searchLabel}
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                data-testid="hits-search"
              />
            </label>
            <label>
              {C.filterLabel}
              <select
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value as HitFilter);
                  setPage(0);
                }}
                data-testid="hits-filter"
              >
                {HIT_FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {C.filters[f]} ({counts[f]})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p role="status" data-testid="hits-count">
            {C.count(shownRows.length, rows.length)} {C.weakCount(counts.schwach)}
          </p>
          <p role="status" aria-live="polite" data-testid="hits-live" className="live">
            {note ?? ''}
          </p>
          {clarifyDraftCount() > 0 && (
            <p className="box box-info">
              {C.draftNote}{' '}
              <button type="button" className="btn" onClick={() => clearClarifyDrafts()}>
                Entwürfe verwerfen
              </button>
            </p>
          )}
          {shownRows.length === 0 ? (
            <p data-testid="hits-empty">{C.empty}</p>
          ) : (
            <>
              <ul className="rlist" data-testid="hits-list">
                {visible.map((r) => (
                  <HitCard
                    key={r.id}
                    row={r}
                    loaded={loaded}
                    onSaved={(what, name, g) => setNote(C.saved(what, name, g))}
                    onWithdrawn={(name) => setNote(C.withdrawn(name))}
                  />
                ))}
              </ul>
              <nav className="pager" aria-label={C.title}>
                <button
                  type="button"
                  className="btn"
                  disabled={p === 0}
                  onClick={() => setPage(p - 1)}
                  data-testid="hits-prev"
                >
                  {C.prev}
                </button>
                <span data-testid="hits-page">{C.page(p + 1, pages)}</span>
                <button
                  type="button"
                  className="btn"
                  disabled={p >= pages - 1}
                  onClick={() => setPage(p + 1)}
                  data-testid="hits-next"
                >
                  {C.next}
                </button>
              </nav>
            </>
          )}
        </>
      )}
    </article>
  );
}
