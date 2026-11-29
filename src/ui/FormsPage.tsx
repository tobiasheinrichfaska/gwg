// "Klären > Rechtsformen": all legal forms (built-in and own), the questions of the import, and the actions on them. Thin: the forms,
// counts and questions come from `viewmodel/formsList.ts`, what an action does comes from src/logic/formActions.ts through
// `viewmodel/formsFlow.ts`. Every action asks for a reason, shows its effect first (for a change: the affected mandates), saves
// through the one central save and is logged. The legal classification of an own form is the firm's; gwg checks none of it.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type AppState,
  type CheckType,
  type DateKey,
  type FormAction,
  type Reason,
} from '../logic/index.ts';
import {
  clarifyDraftCount,
  clearClarifyDrafts,
  getClarifyDraft,
  setClarifyDraft,
} from './clarifyDrafts.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { FORMS_ERROR_TEXTS, FORMS_UI as F, formatDateDe } from './texts.ts';
import { pageCount, pageOf } from './viewmodel/clarifyList.ts';
import { reasonOk } from './viewmodel/clarifyFlow.ts';
import {
  affectedViews,
  formRows,
  questionViews,
  suggestFormKey,
  type FormRow,
  type QuestionView,
} from './viewmodel/formsList.ts';
import { previewForm, saveForm, type FormPreview } from './viewmodel/formsFlow.ts';

const errorText = (r: Reason): string => FORMS_ERROR_TEXTS[r] ?? editErrorText(r);

type PanelKind = 'question-assign' | 'question-new' | 'create' | 'alias' | 'change' | 'remove';

interface Panel {
  owner: string;
  kind: PanelKind;
}

interface SavedNote {
  kind: PanelKind;
  generation: number;
  affected: number;
  fromQuestion: boolean;
}

const CHECK_TYPES: CheckType[] = ['A', 'B', 'C'];
const AFFECTED_SHOWN = 20;

function Preview({
  state,
  preview,
  kind,
  label,
}: {
  state: AppState;
  preview: FormPreview | null;
  kind: PanelKind;
  label: string;
}) {
  if (preview === null) return <p className="muted">{F.previewNone}</p>;
  if (!preview.ok)
    return (
      <p role="alert" className="box box-error" data-testid="forms-preview-error">
        <strong>{F.previewFailed}:</strong> {errorText(preview.reason)}
      </p>
    );
  const o = preview.outcome;
  return (
    <div data-testid="forms-effect">
      {o.change !== null && (
        <>
          <ul className="facts-list">
            {o.change.before.label !== o.change.after.label && (
              <li>{F.previewChangeLines.label(o.change.before.label, o.change.after.label)}</li>
            )}
            {o.change.before.checkType !== o.change.after.checkType && (
              <li>
                {F.previewChangeLines.checkType(
                  o.change.before.checkType,
                  o.change.after.checkType,
                )}
              </li>
            )}
            {o.change.before.registerLookup !== o.change.after.registerLookup && (
              <li>
                {F.previewChangeLines.registerLookup(
                  o.change.before.registerLookup,
                  o.change.after.registerLookup,
                )}
              </li>
            )}
          </ul>
          <div className="box box-warn" data-testid="forms-affected">
            <p>
              <strong>{F.affectedTitle(o.affectedMandates.length)}</strong>
            </p>
            {o.affectedMandates.length > 0 && (
              <>
                <p>
                  {F.affectedDuties(
                    o.change.before.checkType,
                    o.change.before.registerLookup,
                    o.change.after.checkType,
                    o.change.after.registerLookup,
                  )}
                </p>
                <ul className="affected">
                  {affectedViews(state, o.affectedMandates.slice(0, AFFECTED_SHOWN)).map((a) => (
                    <li key={a.id} data-testid="forms-affected-mandate">
                      {F.affectedLine(a.id, a.name, a.active)}
                    </li>
                  ))}
                </ul>
                {o.affectedMandates.length > AFFECTED_SHOWN && (
                  <p>{F.affectedMore(o.affectedMandates.length - AFFECTED_SHOWN)}</p>
                )}
              </>
            )}
          </div>
          {(o.affectedParties.length > 0 || o.affectedPending.length > 0) && (
            <div className="box box-warn" data-testid="forms-affected-extra">
              {o.affectedParties.length > 0 && (
                <>
                  <p>
                    <strong>{F.affectedPartiesTitle(o.affectedParties.length)}</strong>
                  </p>
                  <ul className="affected">
                    {o.affectedParties.slice(0, AFFECTED_SHOWN).map((a) => (
                      <li key={a.key} data-testid="forms-affected-party">
                        {F.affectedPartyLine(a.name, a.registerNumber)}
                      </li>
                    ))}
                  </ul>
                  {o.affectedParties.length > AFFECTED_SHOWN && (
                    <p>{F.affectedMore(o.affectedParties.length - AFFECTED_SHOWN)}</p>
                  )}
                </>
              )}
              {o.affectedPending.length > 0 && (
                <>
                  <p data-testid="forms-affected-pending">
                    <strong>
                      {F.affectedPendingTitle(
                        o.affectedPending.reduce((n, q) => n + q.count, 0),
                        o.affectedPending.length,
                      )}
                    </strong>
                  </p>
                  <ul className="affected">
                    {o.affectedPending.map((q) => (
                      <li key={q.text}>{F.affectedPendingLine(q.text, q.count)}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}
      {kind === 'remove' && <p>{F.previewRemove(label, o.freedSpellings.length)}</p>}
      {(kind === 'question-assign' || kind === 'question-new') && (
        <p className="muted">{F.previewLater}</p>
      )}
    </div>
  );
}

function FormPanel({
  state,
  today,
  kind,
  draftKey,
  question,
  form,
  onDone,
  onCancel,
}: {
  state: AppState;
  today: DateKey;
  kind: PanelKind;
  draftKey: string;
  question: QuestionView | null;
  form: FormRow | null;
  onDone: (n: SavedNote) => void;
  onCancel: () => void;
}) {
  const { controller } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const allForms = useMemo(() => formRows(state), [state]);
  const taken = useMemo(() => new Set(allForms.map((f) => f.key)), [allForms]);
  const [reason, setReasonState] = useState(() => getClarifyDraft(draftKey));
  const [formKey, setFormKey] = useState('');
  const [name, setName] = useState(kind === 'change' && form ? form.label : '');
  const [keyEdited, setKeyEdited] = useState<string | null>(null);
  const [checkType, setCheckType] = useState<CheckType | ''>(
    kind === 'change' && form ? form.checkType : '',
  );
  const [register, setRegister] = useState<boolean>(
    kind === 'change' && form ? form.registerLookup : true,
  );
  const [aliases, setAliases] = useState('');
  const [alias, setAlias] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const setReason = (t: string) => {
    setReasonState(t);
    setClarifyDraft(draftKey, t);
    setError(null);
  };
  const key = keyEdited ?? suggestFormKey(name, taken);
  const aliasList = aliases
    .split('\n')
    .map((x) => x.trim())
    .filter((x) => x !== '');

  const action: FormAction | null = useMemo(() => {
    if (kind === 'question-assign')
      return question && formKey !== ''
        ? { kind: 'question-assign', text: question.text, formKey }
        : null;
    if (kind === 'question-new' || kind === 'create') {
      if (name.trim() === '' || checkType === '') return null;
      const f = {
        key,
        label: name.trim(),
        checkType,
        registerLookup: register,
        aliases: aliasList,
      };
      return kind === 'create' || question === null
        ? { kind: 'create', form: f }
        : { kind: 'question-new', text: question.text, form: f };
    }
    if (kind === 'alias')
      return form && alias.trim() !== '' ? { kind: 'alias', formKey: form.key, alias } : null;
    if (kind === 'change') {
      if (!form || checkType === '') return null;
      const patch: Record<string, unknown> = {};
      if (name.trim() !== form.label) patch.label = name.trim();
      if (checkType !== form.checkType) patch.checkType = checkType;
      if (register !== form.registerLookup) patch.registerLookup = register;
      return { kind: 'change', key: form.key, patch };
    }
    return form ? { kind: 'remove', key: form.key } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, question, form, formKey, name, key, checkType, register, aliases, alias]);

  const preview = useMemo<FormPreview | null>(
    () => (action === null ? null : previewForm(state, action, today)),
    [state, action, today],
  );
  const canSave = action !== null && reasonOk(reason) && preview !== null && preview.ok && !saving;
  const run = async () => {
    if (!canSave || action === null) return;
    setSaving(true);
    setError(null);
    const r = await saveForm(controller, action, reason);
    setSaving(false);
    if (r.ok) {
      setClarifyDraft(draftKey, '');
      onDone({
        kind,
        generation: r.value.info.generation,
        affected: r.value.outcome.affectedMandates.length,
        fromQuestion: question !== null,
      });
    } else setError(r.reason);
  };
  const id = `fpanel-${draftKey.replace(/[^a-z0-9]/gi, '')}`;
  const newFields = kind === 'question-new' || kind === 'create' || kind === 'change';
  return (
    <section
      className="rpanel"
      aria-labelledby={`${id}-title`}
      data-testid="forms-panel"
      data-kind={kind}
    >
      <h3 id={`${id}-title`} ref={heading} tabIndex={-1} data-testid="forms-panel-title">
        {F.panelTitle[kind]}
      </h3>
      <p>{F.panelText[kind]}</p>
      <p className="box box-warn" data-testid="forms-responsibility">
        {F.responsibility}
      </p>
      {question !== null && (
        <p data-testid="forms-panel-question">
          <strong>{F.questionLine(question.text, question.count)}</strong>
        </p>
      )}
      {kind === 'question-assign' && (
        <label>
          {F.formPickLabel}
          <select
            value={formKey}
            onChange={(e) => setFormKey(e.target.value)}
            data-testid="forms-pick"
          >
            <option value="">{F.formPickNone}</option>
            {allForms.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {newFields && (
        <>
          <label>
            {kind === 'change' ? F.labelLabel : F.nameLabel}
            <input
              type="text"
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              data-testid="forms-name"
            />
          </label>
          {kind !== 'change' && (
            <label>
              {F.keyLabel}
              <input
                type="text"
                value={key}
                maxLength={40}
                onChange={(e) => setKeyEdited(e.target.value)}
                data-testid="forms-key"
              />
            </label>
          )}
          <label>
            {F.checkTypeLabel}
            <select
              value={checkType}
              onChange={(e) => setCheckType(e.target.value as CheckType | '')}
              data-testid="forms-checktype"
            >
              <option value="">{F.formPickNone}</option>
              {CHECK_TYPES.map((t) => (
                <option key={t} value={t}>
                  {F.checkTypes[t]}
                </option>
              ))}
            </select>
          </label>
          {checkType !== '' && (
            <p className="muted" data-testid="forms-checktype-help">
              {F.checkTypeConsequence[checkType]}
            </p>
          )}
          <label className="radio">
            <input
              type="checkbox"
              checked={register}
              onChange={(e) => setRegister(e.target.checked)}
              data-testid="forms-register"
            />
            {F.registerLabel}
          </label>
          <p className="muted">{F.registerHelp}</p>
          {kind !== 'change' && (
            <label>
              {F.aliasesLabel}
              <textarea
                value={aliases}
                onChange={(e) => setAliases(e.target.value)}
                data-testid="forms-aliases"
              />
            </label>
          )}
        </>
      )}
      {kind === 'alias' && (
        <label>
          {F.aliasLabel}
          <input
            type="text"
            value={alias}
            maxLength={100}
            onChange={(e) => setAlias(e.target.value)}
            data-testid="forms-alias"
          />
        </label>
      )}
      <label>
        {F.reasonInputLabel}
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          data-testid="forms-reason"
        />
      </label>
      {reason !== '' && !reasonOk(reason) && (
        <p className="muted" data-testid="forms-reason-invalid">
          {F.reasonInvalid}
        </p>
      )}
      <p className="muted">{F.draftNote}</p>
      <h4>{F.previewTitle}</h4>
      <Preview state={state} preview={preview} kind={kind} label={form?.label ?? ''} />
      {error !== null && (
        <p role="alert" className="box box-error" data-testid="forms-error" data-reason={error}>
          <strong>{F.failed}:</strong> {errorText(error)}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => void run()}
          data-testid="forms-save"
        >
          {saving ? F.saving : F.save}
        </button>
        <button type="button" className="btn" onClick={onCancel} data-testid="forms-cancel">
          {F.cancel}
        </button>
      </div>
    </section>
  );
}

export function FormsPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const rows = useMemo(() => (state ? formRows(state) : []), [state]);
  const questions = useMemo(() => (state ? questionViews(state) : []), [state]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [saved, setSaved] = useState<SavedNote | null>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (saved) savedHeading.current?.focus();
  }, [saved]);
  if (!state) return null;

  const needle = search.trim().toLowerCase();
  const shown =
    needle === ''
      ? rows
      : rows.filter((r) =>
          `${r.label} ${r.key} ${r.spellings.join(' ')}`.toLowerCase().includes(needle),
        );
  const pages = pageCount(shown.length);
  const p = Math.min(page, pages - 1);
  const visible = pageOf(shown, p);
  const open = (pn: Panel) => {
    setSaved(null);
    setPanel(pn);
  };
  const done = (n: SavedNote) => {
    setPanel(null);
    setSaved(n);
  };
  const panelFor = (
    owner: string,
    kind: PanelKind,
    question: QuestionView | null,
    form: FormRow | null,
  ) => (
    <FormPanel
      key={`${owner}|${kind}`}
      state={state}
      today={today}
      kind={kind}
      draftKey={`form-${kind}|${owner}`}
      question={question}
      form={form}
      onDone={done}
      onCancel={() => setPanel(null)}
    />
  );
  const btn = (owner: string, kind: PanelKind, label: string, aria: string, testId: string) => (
    <button
      type="button"
      className="btn"
      aria-label={F.actionLabel(label, aria)}
      onClick={() => open({ owner, kind })}
      data-testid={testId}
    >
      {label}
    </button>
  );

  return (
    <article className="page">
      <h1>{F.title}</h1>
      <p role="status" aria-live="polite" data-testid="forms-live" className="live">
        {saved ? `${F.savedTitle}. ${F.savedKinds[saved.kind]}` : ''}
      </p>
      <p>{F.intro}</p>
      <p className="box box-warn" data-testid="forms-warn">
        {F.responsibility}
      </p>
      <details>
        <summary>{F.typesTitle}</summary>
        <p>{F.typesText}</p>
        <ul>
          {CHECK_TYPES.map((t) => (
            <li key={t}>{F.checkTypes[t]}</li>
          ))}
        </ul>
      </details>

      {saved && (
        <section
          className="box box-info"
          data-testid="forms-saved"
          aria-labelledby="forms-saved-title"
        >
          <h2
            id="forms-saved-title"
            ref={savedHeading}
            tabIndex={-1}
            data-testid="forms-saved-title"
          >
            {F.savedTitle}
          </h2>
          <p>{F.savedKinds[saved.kind]}</p>
          <p>{F.savedText(saved.generation)}</p>
          {saved.fromQuestion && <p data-testid="forms-saved-next-import">{F.savedNextImport}</p>}
          {saved.affected > 0 && (
            <p data-testid="forms-saved-affected">{F.savedAffected(saved.affected)}</p>
          )}
          <button type="button" className="btn" onClick={() => setSaved(null)}>
            {F.dismiss}
          </button>
        </section>
      )}
      {clarifyDraftCount() > 0 && panel === null && (
        <p className="box box-info">
          {F.draftNote}{' '}
          <button type="button" className="btn" onClick={() => clearClarifyDrafts()}>
            {F.discardDrafts}
          </button>
        </p>
      )}

      <section aria-labelledby="forms-questions-title" data-testid="forms-questions">
        <h2 id="forms-questions-title">{F.questionsTitle}</h2>
        <p>{F.questionsText}</p>
        <p className="muted">{F.questionsNote}</p>
        {state.clarification !== null &&
          Object.keys(state.clarification.pendingMandateParties).length > 0 && (
            <p data-testid="forms-pending">
              {F.pendingLine(Object.keys(state.clarification.pendingMandateParties).length)}
            </p>
          )}
        {state.clarification === null ? (
          <p data-testid="forms-questions-none">{F.questionsNone}</p>
        ) : questions.length === 0 ? (
          <p data-testid="forms-questions-empty">{F.questionsEmpty}</p>
        ) : (
          <ul className="rlist">
            {questions.map((q) => {
              const owner = `q:${q.text}`;
              const mine = panel !== null && panel.owner === owner ? panel : null;
              return (
                <li
                  key={owner}
                  className="rcard"
                  data-testid="forms-question"
                  data-answered={q.answeredAs ? 'yes' : 'no'}
                >
                  <p className="rcard-title">{F.questionLine(q.text, q.count)}</p>
                  {q.examples.length > 0 && (
                    <p className="muted">{F.questionExamples(q.examples)}</p>
                  )}
                  {q.answeredAs !== null ? (
                    <p data-testid="forms-question-answered">
                      {F.questionAnswered(q.answeredAs.label)}
                    </p>
                  ) : !q.answerable ? (
                    <p>{F.questionNotAnswerable}</p>
                  ) : mine !== null ? (
                    panelFor(owner, mine.kind, q, null)
                  ) : (
                    <div className="ractions">
                      {btn(
                        owner,
                        'question-assign',
                        F.questionAssign,
                        F.questionLine(q.text, q.count),
                        'act-question-assign',
                      )}
                      {btn(
                        owner,
                        'question-new',
                        F.questionNew,
                        F.questionLine(q.text, q.count),
                        'act-question-new',
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <h2>{F.listTitle}</h2>
      {panel !== null && panel.owner === 'new' ? (
        panelFor('new', 'create', null, null)
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => open({ owner: 'new', kind: 'create' })}
          data-testid="forms-new"
        >
          {F.newFormButton}
        </button>
      )}
      <label>
        {F.searchLabel}
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          data-testid="forms-search"
        />
      </label>
      <p role="status" data-testid="forms-count">
        {F.count(shown.length, rows.length)}
      </p>
      <ul className="rlist" data-testid="forms-list">
        {visible.map((f) => {
          const owner = `f:${f.key}`;
          const mine = panel !== null && panel.owner === owner ? panel : null;
          return (
            <li key={f.key} className="rcard" data-testid="forms-card" data-key={f.key}>
              <p className="rcard-title">
                <span data-testid="forms-card-label">{f.label}</span>
              </p>
              <p className="tags">
                <span className="badge">{f.builtin ? F.builtin : F.own}</span>
                {f.proposal && (
                  <span className="badge" data-testid="forms-proposal">
                    {F.proposal}
                  </span>
                )}
              </p>
              <p>
                {F.checkTypes[f.checkType]}
                <br />
                {f.registerLookup ? F.registerYes : F.registerNo}
                <br />
                <span data-testid="forms-card-count">{F.mandates(f.mandateCount)}</span>
              </p>
              {f.proposal && <p className="muted">{F.proposalNote}</p>}
              {!f.builtin && f.createdOn !== null && (
                <p className="muted">{F.createdLine(formatDateDe(f.createdOn), f.reason ?? '')}</p>
              )}
              <details>
                <summary>
                  {F.spellings} ({f.spellings.length})
                </summary>
                <ul className="spellings" data-testid="forms-card-spellings">
                  {f.spellings.slice(0, 30).map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                {f.spellings.length > 30 && <p>{F.moreSpellings(f.spellings.length - 30)}</p>}
              </details>
              {mine !== null ? (
                panelFor(owner, mine.kind, null, f)
              ) : (
                <>
                  <div className="ractions">
                    {btn(owner, 'alias', F.actionAlias, f.label, 'act-alias')}
                    {!f.builtin && btn(owner, 'change', F.actionChange, f.label, 'act-change')}
                    {!f.builtin &&
                      f.removable &&
                      btn(owner, 'remove', F.actionRemove, f.label, 'act-remove')}
                  </div>
                  {!f.builtin && !f.removable && (
                    <p className="muted" data-testid="forms-remove-blocked">
                      {F.removeBlocked(f.mandateCount)}
                    </p>
                  )}
                  {f.builtin && <p className="muted">{F.builtinNote}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <nav className="pager" aria-label={F.listTitle}>
        <button
          type="button"
          className="btn"
          disabled={p === 0}
          onClick={() => {
            setPage(p - 1);
            setPanel(null);
          }}
          data-testid="forms-prev"
        >
          {F.prev}
        </button>
        <span data-testid="forms-page">{F.page(p + 1, pages)}</span>
        <button
          type="button"
          className="btn"
          disabled={p >= pages - 1}
          onClick={() => {
            setPage(p + 1);
            setPanel(null);
          }}
          data-testid="forms-next"
        >
          {F.next}
        </button>
      </nav>
    </article>
  );
}
