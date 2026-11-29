// "Klären > Beziehungen": the clarification list of the stored relations. Thin: what is open, hidden or accepted comes from
// `viewmodel/clarifyList.ts` (which asks src/logic/), what an action does comes from src/logic/clarifyActions.ts through
// `viewmodel/clarifyFlow.ts`. Every action asks for a reason, shows its effect first (also who is NOT screened any more), saves
// through the one central save and is logged.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PERSON_ROLE_ALIASES,
  type AppState,
  type ClarifyAction,
  type DateKey,
  type PersonRole,
  type Reason,
} from '../logic/index.ts';
import {
  clarifyDraftCount,
  getClarifyDraft,
  setClarifyDraft,
  clearClarifyDrafts,
} from './clarifyDrafts.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { CLARIFY_ERROR_TEXTS, CLARIFY_UI as C, formatDateDe } from './texts.ts';
import {
  LIST_KINDS,
  OPEN_REASONS,
  DEFAULT_CLARIFY_QUERY,
  cardOf,
  clarifyView,
  listCount,
  onlyIgnoredViews,
  pageCount,
  pageOf,
  partyView,
  queryEntries,
  staleViews,
  type ClarifyQuery,
  type ClarifyView,
  type KindGroup,
  type ListKind,
  type PartyView,
  type RelationCard,
} from './viewmodel/clarifyList.ts';
import {
  previewAction,
  reasonOk,
  saveAction,
  type ActionPreview,
} from './viewmodel/clarifyFlow.ts';

const errorText = (r: Reason): string => CLARIFY_ERROR_TEXTS[r] ?? editErrorText(r);

type PanelKind =
  'relevant' | 'nicht-relevant' | 'rule' | 'acknowledge' | 'withdraw' | 'remove-rule';

interface Panel {
  /** Which card (or group, or stale entry) the panel sits in. */
  owner: string;
  kind: PanelKind;
}

interface SavedNote {
  kind: PanelKind;
  generation: number;
  acknowledged: number;
}

const PERSON_ROLES = Object.keys(PERSON_ROLE_ALIASES) as PersonRole[];

function PartyLine({ p }: { p: PartyView }) {
  return (
    <span className="rparty">
      <strong>{p.name}</strong>{' '}
      <span className="muted">
        ({p.kind === 'gesellschaft' ? C.company : C.person}
        {p.birth !== null && p.birth !== '' ? `, ${C.born(p.birth)}` : ''}
        {p.known ? '' : `, ${C.unknownParty}`})
      </span>
      <br />
      <span className="muted">
        {p.mandateCount > 0 ? C.mandatesOf(p.mandates, p.mandateCount) : C.noMandate}
      </span>
    </span>
  );
}

function EffectView({ preview }: { preview: ActionPreview | null }) {
  if (preview === null) return <p className="muted">{C.previewNone}</p>;
  if (!preview.ok)
    return (
      <p role="alert" className="box box-error" data-testid="clarify-preview-error">
        <strong>{C.previewFailed}:</strong> {errorText(preview.reason)}
      </p>
    );
  const e = preview.effect;
  const shown = 5;
  return (
    <div data-testid="clarify-effect" aria-label={C.previewTitle}>
      <ul className="facts-list">
        <li>{C.previewRelations(e.changedRelations)}</li>
        <li>{C.previewOpen(e.open.before, e.open.after)}</li>
        <li>{C.previewIgnored(e.ignored.before, e.ignored.after)}</li>
        {e.acknowledged > 0 && <li>{C.previewAck(e.acknowledged)}</li>}
        {preview.removal && (
          <li data-testid="effect-rule-removal">
            {C.removeRuleReopened(preview.removal.reopened)}{' '}
            {preview.removal.acknowledgementsRemoved > 0 &&
              C.removeRuleAcks(preview.removal.acknowledgementsRemoved)}
          </li>
        )}
      </ul>
      {e.notScreenedAnymore.length > 0 && (
        <div className="box box-warn" data-testid="effect-not-screened">
          <ul>
            {e.notScreenedAnymore.slice(0, shown).map((t) => (
              <li key={t.key}>
                <strong>{C.previewNotScreened(t.name, t.kind)}</strong>
              </li>
            ))}
          </ul>
          {e.notScreenedAnymore.length > shown && (
            <p>{C.previewMoreTargets(e.notScreenedAnymore.length - shown)}</p>
          )}
        </div>
      )}
      {e.screenedAgain.length > 0 && (
        <ul data-testid="effect-screened-again">
          {e.screenedAgain.slice(0, shown).map((t) => (
            <li key={t.key}>{C.previewScreenedAgain(t.name, t.kind)}</li>
          ))}
        </ul>
      )}
      {e.notScreenedAnymore.length === 0 && e.screenedAgain.length === 0 && (
        <p className="muted">{C.previewNoScreenChange}</p>
      )}
    </div>
  );
}

function ActionPanel({
  state,
  view,
  today,
  kind,
  draftKey,
  relation,
  ruleText,
  caution,
  onDone,
  onCancel,
}: {
  state: AppState;
  view: ClarifyView;
  today: DateKey;
  kind: PanelKind;
  draftKey: string;
  relation: { from: string; to: string; kind: string; role: PersonRole | null } | null;
  ruleText: string | null;
  caution: boolean;
  onDone: (n: SavedNote) => void;
  onCancel: () => void;
}) {
  const { controller } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const [reason, setReasonState] = useState(() => getClarifyDraft(draftKey));
  const [role, setRole] = useState<PersonRole | ''>('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const setReason = (t: string) => {
    setReasonState(t);
    setClarifyDraft(draftKey, t);
    setError(null);
  };
  const action: ClarifyAction | null = useMemo(() => {
    if (kind === 'rule')
      return ruleText === null ? null : { kind: 'rule', text: ruleText, confirmed };
    if (kind === 'remove-rule')
      return ruleText === null ? null : { kind: 'remove-rule', text: ruleText };
    if (relation === null) return null;
    const rel = { ...relation, role: relation.role };
    if (kind === 'relevant')
      return role === '' ? null : { kind: 'relevant', relation: rel, asRole: role };
    if (kind === 'nicht-relevant') return { kind: 'nicht-relevant', relation: rel, confirmed };
    if (kind === 'acknowledge') return { kind: 'acknowledge', relation: rel };
    return { kind: 'withdraw', relation: rel };
  }, [kind, relation, ruleText, role, confirmed]);
  const mustConfirm = (kind === 'nicht-relevant' || kind === 'rule') && caution;
  const blocked = mustConfirm && !confirmed;
  const preview = useMemo<ActionPreview | null>(
    () => (action === null || blocked ? null : previewAction(state, view, action, today)),
    [state, view, action, blocked, today],
  );
  const canSave =
    action !== null && !blocked && reasonOk(reason) && preview !== null && preview.ok && !saving;
  const run = async () => {
    if (!canSave || action === null) return;
    setSaving(true);
    setError(null);
    const r = await saveAction(controller, action, reason);
    setSaving(false);
    if (r.ok) {
      setClarifyDraft(draftKey, '');
      onDone({
        kind,
        generation: r.value.info.generation,
        acknowledged: r.value.outcome.acknowledged,
      });
    } else setError(r.reason);
  };
  const id = `panel-${draftKey.replace(/[^a-z0-9]/gi, '')}`;
  return (
    <section
      className="rpanel"
      aria-labelledby={`${id}-title`}
      data-testid="clarify-panel"
      data-kind={kind}
    >
      <h3 id={`${id}-title`} ref={heading} tabIndex={-1} data-testid="clarify-panel-title">
        {C.panelTitle[kind]}
      </h3>
      <p>{C.panelText[kind]}</p>
      {kind === 'relevant' && (
        <label>
          {C.roleLabel}
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as PersonRole | '')}
            data-testid="clarify-role"
          >
            <option value="">{C.roleNone}</option>
            {PERSON_ROLES.map((r) => (
              <option key={r} value={r}>
                {C.roles[r] ?? r}
              </option>
            ))}
          </select>
        </label>
      )}
      {mustConfirm && (
        <>
          <label className="radio">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              data-testid="clarify-confirm"
            />
            {C.confirmCaution}
          </label>
          {blocked && (
            <p className="muted" data-testid="clarify-confirm-needed">
              {C.confirmNeeded}
            </p>
          )}
        </>
      )}
      <label>
        {C.reasonInputLabel}
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          data-testid="clarify-reason"
        />
      </label>
      {reason !== '' && !reasonOk(reason) && (
        <p className="muted" data-testid="clarify-reason-invalid">
          {C.reasonInvalid}
        </p>
      )}
      <p className="muted">{C.draftNote}</p>
      <h4>{C.previewTitle}</h4>
      <EffectView preview={preview} />
      {error !== null && (
        <p role="alert" className="box box-error" data-testid="clarify-error" data-reason={error}>
          <strong>{C.failed}:</strong> {errorText(error)}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => void run()}
          data-testid="clarify-save"
        >
          {saving ? C.saving : C.save}
        </button>
        <button type="button" className="btn" onClick={onCancel} data-testid="clarify-cancel">
          {C.cancel}
        </button>
      </div>
    </section>
  );
}

function Card({
  card,
  panel,
  onPanel,
  panelNode,
}: {
  card: RelationCard;
  panel: Panel | null;
  onPanel: (p: Panel) => void;
  panelNode: (card: RelationCard, kind: PanelKind) => React.ReactNode;
}) {
  const e = card.entry;
  const rel = e.relation;
  const title = C.cardTitle(card.from.name, rel.kind, card.to.name);
  const mine = panel !== null && panel.owner === card.id ? panel : null;
  const btn = (kind: PanelKind, label: string, on: boolean, testId: string) =>
    on && (
      <button
        type="button"
        className="btn"
        aria-label={C.actionLabel(label, title)}
        onClick={() => onPanel({ owner: card.id, kind })}
        data-testid={testId}
      >
        {label}
      </button>
    );
  return (
    <li
      className="rcard"
      data-testid="clarify-card"
      data-reason={e.reason ?? ''}
      data-status={e.status}
    >
      <article aria-label={title}>
        <p className="rcard-title">
          <span data-testid="card-kind">{rel.kind}</span>{' '}
          <span className="muted">({C.textLabel})</span>
        </p>
        <p>
          <PartyLine p={card.from} />
        </p>
        <p className="muted">{C.directionNote(card.from.name, card.to.name)}</p>
        <p>
          <PartyLine p={card.to} />
        </p>
        <p data-testid="card-status">
          {e.status === 'open' && e.reason !== null ? (
            <>
              <strong>{C.reasonLabel}:</strong> {C.reasons[e.reason]}
              {C.reasonHelp[e.reason] !== undefined && (
                <>
                  <br />
                  <span className="muted">{C.reasonHelp[e.reason]}</span>
                </>
              )}
            </>
          ) : (
            <>
              {C.status[e.status]}
              {e.role !== null && ` – ${C.roleAs(C.roles[e.role] ?? e.role)}`}
            </>
          )}
        </p>
        {card.caution && e.status === 'open' && <p className="muted">{C.cautionNote}</p>}
        {card.ruleExists && <p className="muted">{C.ruleNote}</p>}
        {card.decision !== null && (
          <p className="muted" data-testid="card-decision">
            {C.staleNextLine(
              card.decision.kind,
              C.relevance[card.decision.relevance] ?? card.decision.relevance,
              formatDateDe(card.decision.decidedOn),
            )}
            {card.decision.reason !== undefined && `: ${card.decision.reason}`}
          </p>
        )}
        {card.staleNext.length > 0 && (
          <div data-testid="card-stale-next">
            <strong>{C.staleNext}:</strong>
            <ul>
              {card.staleNext.map((s) => (
                <li key={JSON.stringify([s.decision.from, s.decision.to, s.decision.kind])}>
                  {C.staleNextLine(
                    s.decision.kind,
                    C.relevance[s.decision.relevance] ?? s.decision.relevance,
                    formatDateDe(s.decision.decidedOn),
                  )}{' '}
                  ({C.staleWhy[s.why]})
                </li>
              ))}
            </ul>
          </div>
        )}
        {mine === null ? (
          <div className="ractions">
            {btn('relevant', C.actionRelevant, card.actions.relevant, 'act-relevant')}
            {btn(
              'nicht-relevant',
              C.actionNotRelevant,
              card.actions.nichtRelevant,
              'act-not-relevant',
            )}
            {btn('rule', C.actionRule, card.actions.rule, 'act-rule')}
            {btn('acknowledge', C.actionAcknowledge, card.actions.acknowledge, 'act-acknowledge')}
            {btn('withdraw', C.actionWithdraw, card.actions.withdraw, 'act-withdraw')}
          </div>
        ) : (
          panelNode(card, mine.kind)
        )}
      </article>
    </li>
  );
}

export function ClarifyPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const view = useMemo(() => (state ? clarifyView(state, today) : null), [state, today]);
  const [query, setQuery] = useState<ClarifyQuery>(DEFAULT_CLARIFY_QUERY);
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [saved, setSaved] = useState<SavedNote | null>(null);
  const [groupsShown, setGroupsShown] = useState(5);
  const [staleShown, setStaleShown] = useState(20);
  const [rulesShown, setRulesShown] = useState(10);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (saved) savedHeading.current?.focus();
  }, [saved]);
  const entries = useMemo(() => (view ? queryEntries(view, query) : []), [view, query]);
  if (!state) return null;

  if (view === null)
    return (
      <article className="page">
        <h1>{C.title}</h1>
        <p role="status" aria-live="polite" data-testid="clarify-live" className="live" />
        <section className="box box-info" data-testid="clarify-none">
          <h2>{C.noSnapshotTitle}</h2>
          <p>{C.noSnapshot}</p>
        </section>
      </article>
    );

  const pages = pageCount(entries.length);
  const p = Math.min(page, pages - 1);
  const cards = pageOf(entries, p).map((e) => cardOf(view, e));
  const done = (n: SavedNote) => {
    setPanel(null);
    setSaved(n);
  };
  const stales = staleViews(view);
  const rules = state.decisions.rules;
  const ignoredParties = onlyIgnoredViews(view);
  const notScreened = view.clarification.screening.notScreened;
  const countRows: [string, number][] = [
    ['open', view.counts.open],
    ['ignoredByDecision', view.counts.ignoredByDecision],
    ['ignoredByRule', view.counts.ignoredByRule],
    ['accepted', view.counts.accepted],
    ['staleDecisions', view.counts.staleDecisions],
    ['rules', view.counts.rules],
    ['targets', view.counts.targets],
    ['notScreened', view.counts.notScreened],
    ['onlyIgnored', view.counts.onlyIgnored],
  ];
  const panelFor = (
    owner: string,
    kind: PanelKind,
    relation: { from: string; to: string; kind: string; role: PersonRole | null } | null,
    ruleText: string | null,
    caution: boolean,
  ) => (
    <ActionPanel
      key={`${owner}|${kind}`}
      state={state}
      view={view}
      today={today}
      kind={kind}
      draftKey={`${kind}|${owner}`}
      relation={relation}
      ruleText={ruleText}
      caution={caution}
      onDone={done}
      onCancel={() => setPanel(null)}
    />
  );
  const open = (pn: Panel) => {
    setSaved(null);
    setPanel(pn);
  };

  return (
    <article className="page">
      <h1>{C.title}</h1>
      <p role="status" aria-live="polite" data-testid="clarify-live" className="live">
        {saved ? `${C.savedTitle}. ${C.savedKinds[saved.kind]}` : ''}
      </p>
      <p className="clarify-open" data-testid="clarify-open-count">
        <strong>{C.openHeader(view.counts.open)}</strong>
      </p>
      <p>{C.intro}</p>
      <p className="box box-warn" data-testid="clarify-warn">
        {C.warnNotRelevant}
      </p>
      <p className="muted" data-testid="clarify-stand">
        {C.standLine(
          formatDateDe(view.snapshot.importedOn),
          C.sources[view.snapshot.source] ?? view.snapshot.source,
          view.counts.relations,
          view.counts.parties,
          view.ageDays,
        )}
      </p>

      {saved && (
        <section
          className="box box-info"
          data-testid="clarify-saved"
          aria-labelledby="clarify-saved-title"
        >
          <h2
            id="clarify-saved-title"
            ref={savedHeading}
            tabIndex={-1}
            data-testid="clarify-saved-title"
          >
            {C.savedTitle}
          </h2>
          <p>{C.savedKinds[saved.kind]}</p>
          <p>{C.savedText(saved.generation)}</p>
          {saved.acknowledged > 0 && <p>{C.savedAcks(saved.acknowledged)}</p>}
          <button type="button" className="btn" onClick={() => setSaved(null)}>
            {C.dismiss}
          </button>
        </section>
      )}
      {clarifyDraftCount() > 0 && panel === null && (
        <p className="box box-info">
          {C.draftNote}{' '}
          <button type="button" className="btn" onClick={() => clearClarifyDrafts()}>
            {C.discardDrafts}
          </button>
        </p>
      )}

      <h2>{C.countsTitle}</h2>
      <ul className="facts-list" data-testid="clarify-counts">
        {countRows.map(([k, n]) => (
          <li key={k} data-kind={k}>
            {C.counts[k]}: {n}
          </li>
        ))}
      </ul>
      <h3>{C.reasonsTitle}</h3>
      <ul className="facts-list" data-testid="clarify-reasons">
        {OPEN_REASONS.filter((r) => view.byReason[r] > 0).map((r) => (
          <li key={r} data-reason={r}>
            {C.reasons[r]}: {view.byReason[r]}
          </li>
        ))}
        {view.counts.open === 0 && <li>{C.emptyOpen}</li>}
      </ul>
      <p className="muted">{C.noise}</p>
      <p className="muted">{C.ruleNoRemove}</p>

      {view.groups.length > 0 && (
        <section aria-labelledby="clarify-groups-title" data-testid="clarify-groups">
          <h2 id="clarify-groups-title">{C.groupsTitle}</h2>
          <p>{C.groupsText}</p>
          <ul className="rgroups">
            {view.groups.slice(0, groupsShown).map((g: KindGroup) => {
              const owner = `group:${g.kind}`;
              const mine = panel !== null && panel.owner === owner;
              const first = g.examples[0];
              return (
                <li key={g.kind} className="rcard" data-testid="clarify-group" data-kind={g.kind}>
                  <p className="rcard-title">{C.groupLine(g.spellings[0] ?? g.kind, g.count)}</p>
                  {g.caution && <p className="muted">{C.groupCaution}</p>}
                  <p className="muted">
                    {C.groupExamples}:{' '}
                    {g.examples
                      .map((r) => `${partyView(view, r.from).name} → ${partyView(view, r.to).name}`)
                      .join('; ')}
                  </p>
                  {mine && first ? (
                    panelFor(owner, 'rule', null, g.spellings[0] ?? g.kind, g.caution)
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      aria-label={C.actionLabel(
                        C.groupRule,
                        C.groupLine(g.spellings[0] ?? g.kind, g.count),
                      )}
                      onClick={() => open({ owner, kind: 'rule' })}
                      data-testid="group-rule"
                    >
                      {C.groupRule}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {view.groups.length > groupsShown && (
            <button type="button" className="btn" onClick={() => setGroupsShown(groupsShown + 10)}>
              {C.moreGroups(view.groups.length - groupsShown)}
            </button>
          )}
        </section>
      )}

      <section aria-labelledby="clarify-rules-title" data-testid="clarify-rules">
        <h2 id="clarify-rules-title">{C.rulesTitle}</h2>
        <p>{C.rulesText}</p>
        {rules.length === 0 ? (
          <p data-testid="clarify-rules-empty">{C.rulesEmpty}</p>
        ) : (
          <ul className="rlist">
            {rules.slice(0, rulesShown).map((r) => {
              const owner = `rule:${r.kind}`;
              const mine = panel !== null && panel.owner === owner;
              return (
                <li key={owner} className="rcard" data-testid="clarify-rule" data-kind={r.kind}>
                  <p className="rcard-title">
                    {C.ruleLine(r.kind, view.clarification.resolved.ruleCounts[r.kind] ?? 0)}
                  </p>
                  <p className="muted">
                    {C.ruleSince(formatDateDe(r.decidedOn))}
                    {r.reason !== undefined && `. ${C.ruleReason}: ${r.reason}`}
                  </p>
                  {mine ? (
                    panelFor(owner, 'remove-rule', null, r.kind, false)
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      aria-label={C.actionLabel(C.ruleRemove, `„${r.kind}“`)}
                      onClick={() => open({ owner, kind: 'remove-rule' })}
                      data-testid="rule-remove"
                    >
                      {C.ruleRemove}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rules.length > rulesShown && (
          <button type="button" className="btn" onClick={() => setRulesShown(rulesShown + 10)}>
            {C.rulesShowMore(rules.length - rulesShown)}
          </button>
        )}
      </section>

      <h2>{C.listsTitle}</h2>
      <div className="controls">
        <label>
          {C.searchLabel}
          <input
            type="search"
            value={query.search}
            onChange={(e) => {
              setQuery({ ...query, search: e.target.value });
              setPage(0);
            }}
            data-testid="clarify-search"
          />
        </label>
        <label>
          {C.listLabel}
          <select
            value={query.list}
            onChange={(e) => {
              setQuery({ ...query, list: e.target.value as ListKind, reason: 'alle' });
              setPage(0);
              setPanel(null);
            }}
            data-testid="clarify-list"
          >
            {LIST_KINDS.map((k) => (
              <option key={k} value={k}>
                {C.lists[k]} ({listCount(view, k)})
              </option>
            ))}
          </select>
        </label>
        {query.list === 'offen' && (
          <label>
            {C.reasonFilter}
            <select
              value={query.reason}
              onChange={(e) => {
                setQuery({ ...query, reason: e.target.value as ClarifyQuery['reason'] });
                setPage(0);
              }}
              data-testid="clarify-reason-filter"
            >
              <option value="alle">{C.reasonAll}</option>
              {OPEN_REASONS.filter((r) => view.byReason[r] > 0).map((r) => (
                <option key={r} value={r}>
                  {C.reasons[r]} ({view.byReason[r]})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p role="status" data-testid="clarify-count">
        {C.count(entries.length, listCount(view, query.list))}
      </p>
      {entries.length === 0 ? (
        <p data-testid="clarify-empty">
          {query.list === 'offen' && query.search === '' && query.reason === 'alle'
            ? C.emptyOpen
            : C.empty}
        </p>
      ) : (
        <>
          <ul className="rlist" data-testid="clarify-cards">
            {cards.map((card) => (
              <Card
                key={card.id}
                card={card}
                panel={panel}
                onPanel={open}
                panelNode={(c, kind) =>
                  panelFor(c.id, kind, { ...c.entry.relation }, null, c.caution)
                }
              />
            ))}
          </ul>
          <nav className="pager" aria-label={C.listsTitle}>
            <button
              type="button"
              className="btn"
              disabled={p === 0}
              onClick={() => {
                setPage(p - 1);
                setPanel(null);
              }}
              data-testid="clarify-prev"
            >
              {C.prev}
            </button>
            <span data-testid="clarify-page">{C.page(p + 1, pages)}</span>
            <button
              type="button"
              className="btn"
              disabled={p >= pages - 1}
              onClick={() => {
                setPage(p + 1);
                setPanel(null);
              }}
              data-testid="clarify-next"
            >
              {C.next}
            </button>
          </nav>
        </>
      )}

      {stales.length > 0 && (
        <section aria-labelledby="clarify-stale-title" data-testid="clarify-stale">
          <h2 id="clarify-stale-title">{C.staleTitle}</h2>
          <p>{C.staleText}</p>
          <ul className="rlist">
            {stales.slice(0, staleShown).map(({ stale, from, to }) => {
              const owner = `stale:${JSON.stringify([stale.decision.from, stale.decision.to, stale.decision.kind])}`;
              const mine = panel !== null && panel.owner === owner;
              return (
                <li key={owner} className="rcard" data-testid="stale-card" data-why={stale.why}>
                  <p className="rcard-title">
                    {C.staleLine(from.name, stale.decision.kind, to.name)}
                  </p>
                  <p className="muted">
                    {C.staleNextLine(
                      stale.decision.kind,
                      C.relevance[stale.decision.relevance] ?? stale.decision.relevance,
                      formatDateDe(stale.decision.decidedOn),
                    )}{' '}
                    ({C.staleWhy[stale.why]})
                  </p>
                  {mine ? (
                    panelFor(
                      owner,
                      'withdraw',
                      {
                        from: stale.decision.from,
                        to: stale.decision.to,
                        kind: stale.decision.kind,
                        role: null,
                      },
                      null,
                      false,
                    )
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      aria-label={C.actionLabel(
                        C.actionWithdraw,
                        C.staleLine(from.name, stale.decision.kind, to.name),
                      )}
                      onClick={() => open({ owner, kind: 'withdraw' })}
                      data-testid="stale-withdraw"
                    >
                      {C.actionWithdraw}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {stales.length > staleShown && (
            <button type="button" className="btn" onClick={() => setStaleShown(staleShown + 20)}>
              {C.showMore(stales.length - staleShown)}
            </button>
          )}
        </section>
      )}

      {ignoredParties.length > 0 && (
        <section aria-labelledby="clarify-ignored-title" data-testid="clarify-only-ignored">
          <h2 id="clarify-ignored-title">{C.onlyIgnoredTitle}</h2>
          <p>{C.onlyIgnoredText}</p>
          <ul>
            {ignoredParties.slice(0, 20).map((pv) => (
              <li key={pv.key} data-testid="only-ignored-party">
                {pv.name} ({pv.kind === 'gesellschaft' ? C.company : C.person})
              </li>
            ))}
          </ul>
          {ignoredParties.length > 20 && <p>{C.previewMoreTargets(ignoredParties.length - 20)}</p>}
        </section>
      )}

      {notScreened.length > 0 && (
        <section aria-labelledby="clarify-notscreened-title" data-testid="clarify-not-screened">
          <h2 id="clarify-notscreened-title">{C.notScreenedTitle}</h2>
          <p>{C.notScreenedText}</p>
          <ul>
            {notScreened.slice(0, 20).map((n) => (
              <li key={n.party}>
                {C.notScreenedLine(
                  n.identity
                    ? n.identity.kind === 'gesellschaft'
                      ? n.identity.name
                      : `${n.identity.firstname} ${n.identity.surname}`.trim()
                    : partyView(view, n.party).name,
                  C.notScreenedWhy[n.reason] ?? n.reason,
                )}
              </li>
            ))}
          </ul>
          {notScreened.length > 20 && <p>{C.previewMoreTargets(notScreened.length - 20)}</p>}
        </section>
      )}
    </article>
  );
}
