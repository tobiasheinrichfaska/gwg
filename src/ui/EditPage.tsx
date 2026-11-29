// Edit form, quick actions and "saved" view of the mandate detail (round 27). Thin: every rule (fields, status transitions, reason,
// effects on the deadlines) comes from src/logic/edit.ts through `viewmodel/editFlow.ts`; the texts are in texts.ts.
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppState,
  DateKey,
  EditChange,
  EditEffects,
  EditNoteCode,
  Mandate,
  Reason,
  RiskGroup,
} from '../logic/index.ts';
import { editErrorText, valueText } from './editText.ts';
import { useApp } from './state/context.ts';
import { EDIT_UI as E, LIST_UI as L, formatDateDe } from './texts.ts';
import {
  QUICK_KINDS,
  canSave,
  formOf,
  patchOf,
  previewOf,
  quickStates,
  reasonOk,
  saveEdit,
  saveQuick,
  statusChoices,
  type EditForm,
  type EditPreview,
  type QuickKind,
  type Saved,
} from './viewmodel/editFlow.ts';

const dateText = (d: DateKey | null) => (d === null ? E.noValue : formatDateDe(d));

export function ChangeLines({
  changes,
  groups,
}: {
  changes: readonly EditChange[];
  groups: readonly RiskGroup[];
}) {
  return (
    <ul>
      {changes.map((c) => (
        <li key={c.field}>
          {E.changeLine(
            E.fieldLabels[c.field] ?? c.field,
            valueText(c.field, c.before, groups),
            valueText(c.field, c.after, groups),
          )}
        </li>
      ))}
    </ul>
  );
}

export function EffectLines({ effects }: { effects: EditEffects }) {
  const cls = (v: string | null) => v ?? E.notClassified;
  return (
    <dl className="facts" data-testid="edit-effects">
      <div>
        <dt>{E.effectRiskClass}</dt>
        <dd data-testid="effect-class">
          {E.effectLine(cls(effects.riskClass.before), cls(effects.riskClass.after))}
        </dd>
      </div>
      <div>
        <dt>{E.effectNextReview}</dt>
        <dd data-testid="effect-review">
          {E.effectLine(dateText(effects.nextReview.before), dateText(effects.nextReview.after))}
        </dd>
      </div>
      <div>
        <dt>{E.effectDunning}</dt>
        <dd data-testid="effect-dunning">
          {E.effectLine(
            L.dunning[effects.dunning.before] ?? effects.dunning.before,
            L.dunning[effects.dunning.after] ?? effects.dunning.after,
          )}
        </dd>
      </div>
    </dl>
  );
}

export function Notes({ notes }: { notes: readonly EditNoteCode[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="box box-warn" data-testid="edit-notes">
      <strong>{E.noteTitle}:</strong>
      <ul>
        {notes.map((n) => (
          <li key={n} data-note={n}>
            {E.notes[n] ?? n}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PreviewView({ preview, groups }: { preview: EditPreview; groups: readonly RiskGroup[] }) {
  return (
    <section aria-labelledby="preview-title" data-testid="edit-preview" aria-live="polite">
      <h2 id="preview-title">{E.previewTitle}</h2>
      {preview.kind === 'none' && <p>{E.nothingChanged}</p>}
      {preview.kind === 'error' && (
        <p className="box box-error" data-testid="edit-preview-error" data-reason={preview.reason}>
          <strong>{E.previewError}:</strong> {editErrorText(preview.reason)}
        </p>
      )}
      {preview.kind === 'ok' && (
        <>
          <h3>{E.changesTitle}</h3>
          <ChangeLines changes={preview.edit.changes} groups={groups} />
          <h3>{E.effectsTitle}</h3>
          <EffectLines effects={preview.edit.effects} />
          <Notes notes={preview.edit.notes} />
        </>
      )}
    </section>
  );
}

/** The edit form of one mandate. `base` is the mandate as it was when the form was opened (a changed one answers 'stale-state'). */
export function EditMandateView({
  state,
  id,
  today,
  onCancel,
  onSaved,
}: {
  state: AppState;
  id: string;
  today: DateKey;
  onCancel: () => void;
  onSaved: (s: Saved) => void;
}) {
  const { controller } = useApp();
  const [base] = useState<Mandate | undefined>(() => state.mandates.find((m) => m.id === id));
  const [form, setForm] = useState<EditForm | null>(() => (base ? formOf(base) : null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const preview = useMemo(
    () => (base && form ? previewOf(state, base, form, today) : ({ kind: 'none' } as EditPreview)),
    [state, base, form, today],
  );
  if (!base || !form) return <p>{L.none}</p>;
  const set = (patch: Partial<EditForm>) => {
    setForm({ ...form, ...patch });
    setError(null);
  };
  const reasonBad = form.reason !== '' && !reasonOk(form.reason);
  const save = async () => {
    if (!canSave(preview, form.reason, saving)) return;
    setSaving(true);
    setError(null);
    const r = await saveEdit(controller, base, patchOf(base, form), form.reason);
    setSaving(false);
    if (r.ok) onSaved(r.value);
    else setError(r.reason);
  };
  const groupKnown =
    form.riskGroupId === '' || state.riskGroups.some((g) => g.id === form.riskGroupId);
  return (
    <section data-testid="mandate-edit" aria-labelledby="edit-title">
      <h2 id="edit-title" ref={heading} tabIndex={-1} data-testid="edit-title">
        {E.title(base.id)}
      </h2>
      <p>{E.intro}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          {E.groupLabel}
          <select
            value={form.riskGroupId}
            onChange={(e) => set({ riskGroupId: e.target.value })}
            data-testid="edit-group"
          >
            <option value="">{E.groupNone}</option>
            {!groupKnown && (
              <option value={form.riskGroupId}>{E.groupMissing(form.riskGroupId)}</option>
            )}
            {state.riskGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {E.groupOption(g.id, g.name, g.riskClass)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {E.riskReasonLabel}
          <input
            type="text"
            value={form.riskReason}
            maxLength={500}
            onChange={(e) => set({ riskReason: e.target.value })}
            data-testid="edit-risk-reason"
          />
        </label>
        <label className="radio">
          <input
            type="checkbox"
            checked={form.isPep}
            onChange={(e) => set({ isPep: e.target.checked })}
            aria-describedby="pep-hint"
            data-testid="edit-pep"
          />
          <span>{E.pepLabel}</span>
        </label>
        <p id="pep-hint" className="muted">
          {E.pepHint}
        </p>
        <label>
          {E.idStatusLabel}
          <select
            value={form.idStatus}
            onChange={(e) => set({ idStatus: e.target.value as EditForm['idStatus'] })}
            aria-describedby="status-hint"
            data-testid="edit-status"
          >
            {statusChoices(base).map((s) => (
              <option key={s} value={s}>
                {L.idStatus[s] ?? s}
              </option>
            ))}
          </select>
        </label>
        <p id="status-hint" className="muted">
          {E.idStatusHint}
        </p>
        <label>
          {E.firstRequestLabel}
          <input
            type="date"
            value={form.firstRequestOn}
            max={today}
            onChange={(e) => set({ firstRequestOn: e.target.value })}
            data-testid="edit-first-request"
          />
        </label>
        <label>
          {E.lastCheckLabel}
          <input
            type="date"
            value={form.lastCheckOn}
            max={today}
            onChange={(e) => set({ lastCheckOn: e.target.value })}
            data-testid="edit-last-check"
          />
        </label>
        <p className="muted">{E.dateHint}</p>
        <label>
          {E.reasonLabel}
          <input
            type="text"
            value={form.reason}
            maxLength={500}
            required
            aria-describedby="reason-hint"
            aria-invalid={reasonBad}
            onChange={(e) => set({ reason: e.target.value })}
            data-testid="edit-reason"
          />
        </label>
        <p id="reason-hint" className="muted">
          {E.reasonHint}
        </p>
        <PreviewView preview={preview} groups={state.riskGroups} />
        {preview.kind === 'ok' && !reasonOk(form.reason) && (
          <p data-testid="edit-reason-missing">{E.reasonMissing}</p>
        )}
        {error !== null && (
          <p role="alert" className="box box-error" data-testid="edit-error" data-reason={error}>
            <strong>{E.saveFailed}:</strong> {editErrorText(error)}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!canSave(preview, form.reason, saving)}
          data-testid="edit-save"
        >
          {saving ? E.saving : E.save}
        </button>
        <button type="button" className="btn" onClick={onCancel} data-testid="edit-cancel">
          {E.cancel}
        </button>
      </form>
    </section>
  );
}

/** The quick actions of the detail: each with a pre-filled reason the user can change, never without one. */
export function QuickActions({
  state,
  mandate,
  today,
  onSaved,
  only,
}: {
  state: AppState;
  mandate: Mandate;
  today: DateKey;
  onSaved: (s: Saved) => void;
  /** Show only these quick actions (the task page offers the one that fits the task). */
  only?: readonly QuickKind[];
}) {
  const { controller } = useApp();
  const states = useMemo(() => quickStates(state, mandate.id, today), [state, mandate.id, today]);
  const [open, setOpen] = useState<QuickKind | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const run = async (kind: QuickKind) => {
    if (!reasonOk(reason) || saving) return;
    setSaving(true);
    setError(null);
    const r = await saveQuick(controller, kind, mandate, reason);
    setSaving(false);
    if (r.ok) onSaved(r.value);
    else setError(r.reason);
  };
  return (
    <section aria-labelledby="quick-title" data-testid="quick-actions">
      <h3 id="quick-title">{E.quickTitle}</h3>
      <p className="muted">{E.quickIntro}</p>
      {QUICK_KINDS.filter((k) => only === undefined || only.includes(k)).map((kind) => {
        const q = states.find((s) => s.kind === kind);
        const text = E.quick[kind];
        if (!q || !text) return null;
        const isOpen = open === kind && q.available;
        return (
          <div key={kind} data-quick={kind}>
            <button
              type="button"
              className="btn"
              disabled={!q.available}
              aria-expanded={q.available ? isOpen : undefined}
              data-testid={`quick-${kind}`}
              onClick={() => {
                setOpen(isOpen ? null : kind);
                setReason(text.reason);
                setError(null);
              }}
            >
              {text.label}
            </button>
            {!q.available && (
              <p className="muted" data-testid={`quick-${kind}-why`}>
                {q.why === 'already' ? E.quickAlready : E.quickWhy(editErrorText(q.why))}
              </p>
            )}
            {isOpen && q.available && (
              <div className="box box-info" data-testid={`quick-${kind}-panel`}>
                <label>
                  {E.quickReasonLabel}
                  <input
                    type="text"
                    value={reason}
                    maxLength={500}
                    onChange={(e) => {
                      setReason(e.target.value);
                      setError(null);
                    }}
                    data-testid="quick-reason"
                  />
                </label>
                <h4>{E.effectsTitle}</h4>
                <ChangeLines changes={q.edit.changes} groups={state.riskGroups} />
                <EffectLines effects={q.edit.effects} />
                <Notes notes={q.edit.notes} />
                {!reasonOk(reason) && <p>{E.reasonMissing}</p>}
                {error !== null && (
                  <p
                    role="alert"
                    className="box box-error"
                    data-testid="quick-error"
                    data-reason={error}
                  >
                    <strong>{E.saveFailed}:</strong> {editErrorText(error)}
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!reasonOk(reason) || saving}
                  onClick={() => void run(kind)}
                  data-testid="quick-confirm"
                >
                  {saving ? E.saving : E.quickConfirm}
                </button>
                <button type="button" className="btn" onClick={() => setOpen(null)}>
                  {E.cancel}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** After a save: the focus goes to this heading (and the message to the always-present live region of the page). */
export function SavedView({
  saved,
  groups,
  onContinue,
}: {
  saved: Saved;
  groups: readonly RiskGroup[];
  onContinue: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section data-testid="edit-done" aria-labelledby="saved-title">
      <h2 id="saved-title" ref={heading} tabIndex={-1} data-testid="edit-done-title">
        {E.savedTitle}
      </h2>
      <p>{E.savedText(saved.info.generation)}</p>
      <ChangeLines changes={saved.edit.changes} groups={groups} />
      <EffectLines effects={saved.edit.effects} />
      <Notes notes={saved.edit.notes} />
      <button
        type="button"
        className="btn btn-primary"
        onClick={onContinue}
        data-testid="edit-continue"
      >
        {E.backToDetail}
      </button>
    </section>
  );
}
