// The detail of one mandate with edit form and "saved" view, shared by the pages that lead into a mandate (list, tasks, audit).
// Thin: values come from `viewmodel/mandateList.ts`, edits from `EditPage.tsx`.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  effectiveLegalForms,
  type AppState,
  type DateKey,
  type DatevMandateField,
  type EditChange,
  type LegalForm,
  type MergeValue,
  type RiskGroup,
} from '../logic/index.ts';
import { ChangeLines, EditMandateView, QuickActions, SavedView } from './EditPage.tsx';
import { reviewLine } from './listText.ts';
import { EDIT_UI as E, IMPORT_UI as I, LIST_UI as L, formatDateDe } from './texts.ts';
import type { Saved } from './viewmodel/editFlow.ts';
import { fieldValueText } from './viewmodel/importFlow.ts';
import { mandateDetail } from './viewmodel/mandateList.ts';

const fl = (k: string) => L.fields[k] ?? k;
const yesNo = (b: boolean) => (b ? L.yes : L.no);
const date = (d: DateKey | null) => (d === null ? L.none : formatDateDe(d));

export function Detail({
  state,
  id,
  today,
  onBack,
  onEdit,
  onSaved,
  focusHeading,
}: {
  state: AppState;
  id: string;
  today: DateKey;
  onBack: () => void;
  onEdit: () => void;
  onSaved: (s: Saved) => void;
  /** Move the focus to the heading when the detail appears (pages that jump into a mandate). */
  focusHeading?: boolean | undefined;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  const d = useMemo(() => mandateDetail(state, id, today), [state, id, today]);
  const forms = useMemo(() => effectiveLegalForms(state.legalFormBook), [state.legalFormBook]);
  if (!d)
    return (
      <>
        <button type="button" className="btn" onClick={onBack}>
          {L.back}
        </button>
        <p>{L.none}</p>
      </>
    );
  const m = d.mandate;
  const r = d.row;
  const group = state.riskGroups.find((g) => g.id === m.riskGroupId);
  const rows: [string, string][] = [
    [fl('id'), m.id],
    [fl('name'), m.name],
    [fl('legalForm'), forms.find((f) => f.key === m.legalForm)?.label ?? m.legalForm],
    [fl('status'), L.status[r.status] ?? r.status],
    [fl('active'), yesNo(m.active)],
    [fl('idStatus'), L.idStatus[m.idStatus] ?? m.idStatus],
    [
      fl('riskGroup'),
      m.riskGroupId === null
        ? L.notClassified
        : `${m.riskGroupId}${group ? ` – ${group.name}` : ''}`,
    ],
    [fl('riskClass'), r.riskClass ?? L.notClassified],
    [fl('riskReason'), m.riskReason === '' ? L.none : m.riskReason],
    [fl('isPep'), yesNo(m.isPep)],
    [fl('firstRequestOn'), date(m.firstRequestOn)],
    [fl('lastCheckOn'), date(m.lastCheckOn)],
    [fl('endedOn'), date(m.endedOn)],
  ];
  return (
    <section data-testid="mandate-detail">
      <button type="button" className="btn" onClick={onBack}>
        {L.back}
      </button>
      <h2 ref={heading} tabIndex={-1} data-testid="mandate-detail-title">
        {L.detailTitle(m.id)}
      </h2>
      {d.duplicate && <p className="box box-warn">{L.detailDuplicate}</p>}
      <p className="box box-info">{L.editHint}</p>
      <button type="button" className="btn btn-primary" onClick={onEdit} data-testid="edit-open">
        {E.button}
      </button>
      <QuickActions state={state} mandate={m} today={today} onSaved={onSaved} />
      <dl className="facts">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3>{L.deadlinesTitle}</h3>
      <dl className="facts">
        <div>
          <dt>{L.nextReview}</dt>
          <dd>{reviewLine(r)}</dd>
        </div>
        <div>
          <dt>{L.dunningStage}</dt>
          <dd>{L.dunning[r.dunning] ?? r.dunning}</dd>
        </div>
        <div>
          <dt>{L.retentionFrom}</dt>
          <dd>
            {r.retentionFrom === null
              ? L.none
              : L.retention(formatDateDe(r.retentionFrom), r.retentionDue)}
          </dd>
        </div>
      </dl>
      <h3>{L.auditTitle}</h3>
      <p>
        {r.exceptions.length === 0
          ? L.auditNone
          : r.exceptions.map((e) => L.auditLists[e] ?? e).join(', ')}
      </p>
      <h3>{L.issuesTitle}</h3>
      {d.issues.length === 0 ? (
        <p>{L.issuesNone}</p>
      ) : (
        <ul>
          {d.issues.map((i) => (
            <li key={`${i.id}/${i.kind}`}>
              {L.issueLine(L.issueKinds[i.kind] ?? i.kind, formatDateDe(i.since), i.text)}
            </li>
          ))}
        </ul>
      )}
      <h3>{L.logTitle}</h3>
      {d.log.length === 0 ? (
        <p>{L.logNone}</p>
      ) : (
        <ul>
          {d.log.map((e, i) => (
            <li key={i}>
              {formatDateDe(e.at)}: {e.text}
              {e.kind === 'mandate-edit'
                ? editLogFields(e.record, state.riskGroups)
                : e.kind === 'retention-handled'
                  ? retentionLogReason(e.record)
                  : logFields(e.record, forms)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function retentionLogReason(record: unknown) {
  const r = record as { reason?: unknown } | null;
  return typeof r?.reason === 'string' ? <p>{E.logReason(r.reason)}</p> : null;
}

function editLogFields(record: unknown, groups: readonly RiskGroup[]) {
  const r = record as { fields?: EditChange[]; reason?: unknown } | null;
  if (!r || !Array.isArray(r.fields)) return null;
  return (
    <>
      <ChangeLines changes={r.fields} groups={groups} />
      {typeof r.reason === 'string' && <p>{E.logReason(r.reason)}</p>}
    </>
  );
}

function logFields(record: unknown, forms: readonly LegalForm[]) {
  const fields = (
    record as {
      fields?: { field: DatevMandateField; before: MergeValue; after: MergeValue }[];
    } | null
  )?.fields;
  if (!Array.isArray(fields)) return null;
  const show = (field: DatevMandateField, v: MergeValue) =>
    fieldValueText(
      field,
      v,
      forms,
      { active: I.valueActive, inactive: I.valueInactive },
      formatDateDe,
    ) ?? I.valueNone;
  return (
    <ul>
      {fields.map((f) => (
        <li key={f.field}>
          {L.logChange(
            I.fieldLabels[f.field] ?? f.field,
            show(f.field, f.before),
            show(f.field, f.after),
          )}
        </li>
      ))}
    </ul>
  );
}

type View = { kind: 'detail' } | { kind: 'edit' } | { kind: 'saved'; saved: Saved };

/**
 * Detail, edit form and result of a save for one mandate, with the always-present live region. `onBack` leaves the mandate
 * ("Zurück zur Liste" of the detail). Used by the list page and by the pages that jump into a mandate.
 */
export function MandateViews({
  state,
  id,
  today,
  onBack,
  focusHeading,
}: {
  state: AppState;
  id: string;
  today: DateKey;
  onBack: () => void;
  focusHeading?: boolean | undefined;
}) {
  const [view, setView] = useState<View>({ kind: 'detail' });
  const toDetail = () => setView({ kind: 'detail' });
  const toSaved = (saved: Saved) => setView({ kind: 'saved', saved });
  return (
    <>
      <p role="status" aria-live="polite" data-testid="edit-live" className="live">
        {view.kind === 'saved' ? `${E.savedTitle}. ${E.savedText(view.saved.info.generation)}` : ''}
      </p>
      {view.kind === 'detail' && (
        <Detail
          state={state}
          id={id}
          today={today}
          onBack={onBack}
          onEdit={() => setView({ kind: 'edit' })}
          onSaved={toSaved}
          focusHeading={focusHeading}
        />
      )}
      {view.kind === 'edit' && (
        <EditMandateView
          state={state}
          id={id}
          today={today}
          onCancel={toDetail}
          onSaved={toSaved}
        />
      )}
      {view.kind === 'saved' && (
        <SavedView saved={view.saved} groups={state.riskGroups} onContinue={toDetail} />
      )}
    </>
  );
}
