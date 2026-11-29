// "Pflege > Risikogruppen" (round 27): the list of groups with the number of mandates, one change at a time (new, edit, remove) with a
// preview of the mandates it affects, a mandatory reason, and the save through the one central save. No rules here: `editRiskGroups`
// in src/logic/edit.ts decides, `viewmodel/groupsFlow.ts` chains it.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AffectedMandate, DateKey, GroupChange, Reason, RiskClass } from '../logic/index.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { EDIT_UI as E, RISK_UI as R, formatDateDe } from './texts.ts';
import { reasonOk } from './viewmodel/editFlow.ts';
import {
  groupRows,
  newIdLooksRight,
  previewGroups,
  saveGroups,
  type GroupDraft,
  type GroupPreview,
  type GroupsSaved,
} from './viewmodel/groupsFlow.ts';

const CLASSES: readonly RiskClass[] = ['niedrig', 'normal', 'hoch'];
const SHOWN_AFFECTED = 20;
const SAMPLE_IDS = 10;

const date = (d: DateKey | null) => (d === null ? R.noDate : formatDateDe(d));

function ChangeList({ changes }: { changes: readonly GroupChange[] }) {
  return (
    <ul data-testid="group-changes">
      {changes.map((c) => (
        <li key={`${c.kind}/${c.id}`}>
          {c.kind === 'added' && c.after && R.changeAdded(c.id, c.after.name, c.after.riskClass)}
          {c.kind === 'removed' && c.before && R.changeRemoved(c.id, c.before.name)}
          {c.kind === 'changed' &&
            c.before &&
            c.after &&
            R.changeChanged(
              c.id,
              R.groupSummary(c.before.name, c.before.riskClass),
              R.groupSummary(c.after.name, c.after.riskClass),
            )}
        </li>
      ))}
    </ul>
  );
}

function Affected({
  list,
  classChanged,
}: {
  list: readonly AffectedMandate[];
  classChanged: boolean;
}) {
  if (!classChanged) return null;
  return (
    <section data-testid="group-affected">
      <h3>{R.affectedTitle(list.length)}</h3>
      <p className="box box-warn">{R.affectedWarn}</p>
      <ul>
        {list.slice(0, SHOWN_AFFECTED).map((a) => (
          <li key={a.id} data-id={a.id}>
            {R.affectedLine(
              a.id,
              `${a.riskClass.before ?? E.notClassified} → ${a.riskClass.after ?? E.notClassified}`,
              date(a.nextReview.before),
              date(a.nextReview.after),
            )}
          </li>
        ))}
      </ul>
      {list.length > SHOWN_AFFECTED && <p>{R.affectedMore(list.length - SHOWN_AFFECTED)}</p>}
    </section>
  );
}

function PreviewBlock({ preview }: { preview: GroupPreview }) {
  return (
    <section aria-labelledby="gp-title" aria-live="polite" data-testid="group-preview">
      <h3 id="gp-title">{R.previewTitle}</h3>
      {preview.kind === 'none' && <p>{R.nothingChanged}</p>}
      {preview.kind === 'error' && (
        <p className="box box-error" data-testid="group-preview-error" data-reason={preview.reason}>
          <strong>{R.previewError}:</strong> {editErrorText(preview.reason)}
          {preview.inUse.map((u) => (
            <span key={u.groupId} className="block">
              {R.inUseLine(
                u.groupId,
                u.mandateIds.slice(0, SAMPLE_IDS).join(', ') +
                  (u.mandateIds.length > SAMPLE_IDS ? ' …' : ''),
              )}
            </span>
          ))}
        </p>
      )}
      {preview.kind === 'ok' && (
        <>
          <ChangeList changes={preview.edit.changes} />
          <Affected
            list={preview.edit.affectedMandates}
            classChanged={preview.edit.changes.some((c) => c.classChanged)}
          />
        </>
      )}
    </section>
  );
}

export function RiskGroupsPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const [draft, setDraft] = useState<GroupDraft | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const [saved, setSaved] = useState<GroupsSaved | null>(null);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const rows = useMemo(() => (state ? groupRows(state) : []), [state]);
  const preview = useMemo(
    () =>
      state && draft ? previewGroups(state, draft, today) : ({ kind: 'none' } as GroupPreview),
    [state, draft, today],
  );
  const draftKey = draft ? `${draft.kind}/${draft.id}` : '';
  useEffect(() => {
    if (draftKey !== '') formHeading.current?.focus();
  }, [draftKey]);
  useEffect(() => {
    if (saved) savedHeading.current?.focus();
  }, [saved]);
  if (!state) return null;

  const open = (d: GroupDraft) => {
    setDraft(d);
    setReason('');
    setError(null);
    setSaved(null);
  };
  const save = async () => {
    if (!draft || preview.kind !== 'ok' || !reasonOk(reason) || saving) return;
    setSaving(true);
    setError(null);
    const r = await saveGroups(controller, state, draft, reason);
    setSaving(false);
    if (r.ok) {
      setSaved(r.value);
      setDraft(null);
    } else setError(r.reason);
  };

  return (
    <article className="page">
      <h1>{R.title}</h1>
      <p role="status" aria-live="polite" data-testid="groups-live" className="live">
        {saved ? `${R.savedTitle}. ${R.savedText(saved.info.generation)}` : ''}
      </p>
      <p>{R.intro}</p>
      <p className="box box-info">{R.classHint}</p>

      {saved && (
        <section data-testid="groups-done" aria-labelledby="gd-title">
          <h2 id="gd-title" ref={savedHeading} tabIndex={-1} data-testid="groups-done-title">
            {R.savedTitle}
          </h2>
          <p>{R.savedText(saved.info.generation)}</p>
          <ChangeList changes={saved.edit.changes} />
          <Affected
            list={saved.edit.affectedMandates}
            classChanged={saved.edit.changes.some((c) => c.classChanged)}
          />
        </section>
      )}

      {draft ? (
        <form
          data-testid="group-form"
          aria-labelledby="gf-title"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2 id="gf-title" ref={formHeading} tabIndex={-1} data-testid="group-form-title">
            {draft.kind === 'new'
              ? R.newGroup
              : draft.kind === 'edit'
                ? R.editFor(draft.id)
                : R.removeFor(draft.id)}
          </h2>
          {draft.kind === 'new' && (
            <>
              <label>
                {R.idLabel}
                <input
                  type="text"
                  value={draft.id}
                  maxLength={40}
                  autoCapitalize="characters"
                  aria-describedby="gid-hint"
                  aria-invalid={draft.id !== '' && !newIdLooksRight(draft.id)}
                  onChange={(e) => setDraft({ ...draft, id: e.target.value.trim() })}
                  data-testid="group-id"
                />
              </label>
              <p id="gid-hint" className="muted">
                {R.idHint}
              </p>
            </>
          )}
          {draft.kind !== 'remove' && (
            <>
              <label>
                {R.nameLabel}
                <input
                  type="text"
                  value={draft.name}
                  maxLength={200}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  data-testid="group-name"
                />
              </label>
              <label>
                {R.classLabel}
                <select
                  value={draft.riskClass}
                  onChange={(e) => setDraft({ ...draft, riskClass: e.target.value as RiskClass })}
                  data-testid="group-class"
                >
                  {CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {R.classNames[c]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            {R.reasonLabel}
            <input
              type="text"
              value={reason}
              maxLength={500}
              required
              aria-describedby="gr-hint"
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              data-testid="group-reason"
            />
          </label>
          <p id="gr-hint" className="muted">
            {R.reasonHint}
          </p>
          <PreviewBlock preview={preview} />
          {preview.kind === 'ok' && !reasonOk(reason) && <p>{R.reasonMissing}</p>}
          {error !== null && (
            <p role="alert" className="box box-error" data-testid="group-error" data-reason={error}>
              <strong>{R.saveFailed}:</strong> {editErrorText(error)}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={preview.kind !== 'ok' || !reasonOk(reason) || saving}
            data-testid="group-save"
          >
            {saving ? R.saving : R.save}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setDraft(null)}
            data-testid="group-cancel"
          >
            {R.cancel}
          </button>
        </form>
      ) : (
        <section aria-labelledby="gl-title">
          <h2 id="gl-title">{R.listTitle}</h2>
          <p data-testid="groups-count" role="status">
            {R.count(rows.length)}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => open({ kind: 'new', id: '', name: '', riskClass: 'normal' })}
            data-testid="group-new"
          >
            {R.newGroup}
          </button>
          <ul className="groups" data-testid="groups-list">
            {rows.map(({ group: g, ids }) => (
              <li key={g.id} data-testid="group-row" data-id={g.id}>
                <strong>{g.id}</strong> – {g.name}
                <br />
                <span>
                  {R.classLine(R.classNames[g.riskClass] ?? g.riskClass)} · {R.usedBy(ids.length)}
                </span>
                <div>
                  <button
                    type="button"
                    className="btn"
                    aria-label={R.editFor(g.id)}
                    onClick={() =>
                      open({ kind: 'edit', id: g.id, name: g.name, riskClass: g.riskClass })
                    }
                    data-testid="group-edit"
                  >
                    {R.edit}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    aria-label={R.removeFor(g.id)}
                    disabled={ids.length > 0}
                    onClick={() => open({ kind: 'remove', id: g.id })}
                    data-testid="group-remove"
                  >
                    {R.remove}
                  </button>
                </div>
                {ids.length > 0 && (
                  <p className="muted" data-testid="group-remove-blocked">
                    {R.removeBlocked(
                      ids.length,
                      ids.slice(0, SAMPLE_IDS).join(', ') + (ids.length > SAMPLE_IDS ? ' …' : ''),
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
