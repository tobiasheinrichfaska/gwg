import {
  fail,
  ok,
  type AppData,
  type DateKey,
  type IdStatus,
  type Mandate,
  type Person,
  type Result,
} from './model.ts';
import { AUDIT_CHECKLIST_IDS } from './config.ts';
import { isOpenSanction } from './auditReport.ts';
import { auditExceptions, auditIsClean, checkMandate, retentionDueFrom } from './rules.ts';
import { isDateKey } from './time.ts';

/** Change operations: pure and immutable; each returns new data with one appended log entry. */

function withLog(
  data: AppData,
  mandateId: string | null,
  kind: string,
  text: string,
  nowIso: string,
): AppData {
  return { ...data, log: [...data.log, { at: nowIso, mandateId, kind, text }] };
}

/** Applies `change` to one mandate, validates the result and logs it. */
function change(
  data: AppData,
  id: string,
  nowIso: string,
  kind: string,
  text: string,
  fn: (m: Mandate) => Result<Mandate>,
): Result<AppData> {
  const m = data.mandates.find((x) => x.id === id);
  if (!m) return fail('bad-id');
  const next = fn(m);
  if (!next.ok) return next;
  const checked = checkMandate(next.value, data.groups);
  if (!checked.ok) return checked;
  const mandates = data.mandates.map((x) => (x.id === id ? checked.value : x));
  return ok(withLog({ ...data, mandates }, id, kind, text, nowIso));
}

export function upsertMandate(data: AppData, m: Mandate, nowIso: string): Result<AppData> {
  const checked = checkMandate(m, data.groups);
  if (!checked.ok) return checked;
  const exists = data.mandates.some((x) => x.id === m.id);
  const mandates = exists
    ? data.mandates.map((x) => (x.id === m.id ? m : x))
    : [...data.mandates, m];
  return ok(
    withLog(
      { ...data, mandates },
      m.id,
      'mandate',
      exists ? 'Mandat geändert' : 'Mandat angelegt',
      nowIso,
    ),
  );
}

/** Sets a status by hand; 'vollstaendig' needs a recorded check date (use `recordCheck` otherwise). */
export function setIdStatus(
  data: AppData,
  id: string,
  status: IdStatus,
  nowIso: string,
): Result<AppData> {
  return change(data, id, nowIso, 'status', `Status: ${status}`, (m) =>
    ok({ ...m, idStatus: status }),
  );
}

export function recordFirstRequest(
  data: AppData,
  id: string,
  day: DateKey,
  nowIso: string,
): Result<AppData> {
  if (!isDateKey(day)) return fail('bad-date');
  return change(data, id, nowIso, 'request', `Erste Anforderung am ${day}`, (m) => {
    if (m.idStatus === 'vollstaendig') return fail('bad-status');
    return ok({
      ...m,
      firstRequestOn: day,
      idStatus: m.idStatus === 'leer' ? 'unvollstaendig' : m.idStatus,
    });
  });
}

/** Identification or periodic review done. */
export function recordCheck(
  data: AppData,
  id: string,
  day: DateKey,
  nowIso: string,
): Result<AppData> {
  if (!isDateKey(day)) return fail('bad-date');
  return change(data, id, nowIso, 'check', `Prüfung erledigt am ${day}`, (m) =>
    ok({ ...m, lastCheckOn: day, idStatus: 'vollstaendig', firstRequestOn: null }),
  );
}

export function classify(
  data: AppData,
  id: string,
  groupId: string,
  reason: string,
  suggestedGroupId: string | null,
  nowIso: string,
): Result<AppData> {
  if (suggestedGroupId !== null && suggestedGroupId !== groupId && reason.trim() === '') {
    return fail('bad-risk-reason');
  }
  return change(data, id, nowIso, 'classify', `Risikogruppe: ${groupId}`, (m) =>
    ok({ ...m, riskGroupId: groupId, riskReason: reason.trim() }),
  );
}

export function setPep(data: AppData, id: string, isPep: boolean, nowIso: string): Result<AppData> {
  return change(data, id, nowIso, 'pep', `PEP: ${isPep ? 'ja' : 'nein'}`, (m) =>
    ok({ ...m, isPep }),
  );
}

export function endMandate(
  data: AppData,
  id: string,
  day: DateKey,
  nowIso: string,
): Result<AppData> {
  if (!isDateKey(day)) return fail('bad-date');
  return change(data, id, nowIso, 'end', `Mandat beendet am ${day}`, (m) =>
    ok({ ...m, active: false, endedOn: day }),
  );
}

export function reactivate(data: AppData, id: string, nowIso: string): Result<AppData> {
  return change(data, id, nowIso, 'reactivate', 'Mandat reaktiviert', (m) =>
    ok({ ...m, active: true, endedOn: null }),
  );
}

/** After the dunning ladder ended; a human decided. Only from 'eskalation'. */
export function terminateRelationship(data: AppData, id: string, nowIso: string): Result<AppData> {
  return change(data, id, nowIso, 'terminate', 'Geschäftsbeziehung gekündigt', (m) =>
    m.idStatus === 'eskalation' ? ok({ ...m, idStatus: 'gekuendigt' }) : fail('bad-status'),
  );
}

export function upsertPerson(data: AppData, p: Person, nowIso: string): Result<AppData> {
  if (!data.mandates.some((m) => m.id === p.mandateId)) return fail('bad-person');
  if (p.id.trim() === '' || p.lastName.trim() === '') return fail('bad-person');
  const existing = data.persons.find((x) => x.id === p.id);
  if (existing && existing.mandateId !== p.mandateId) return fail('bad-person');
  const persons = existing
    ? data.persons.map((x) => (x.id === p.id ? p : x))
    : [...data.persons, p];
  return ok(
    withLog(
      { ...data, persons },
      p.mandateId,
      'person',
      `Person ${p.id} ${existing ? 'geändert' : 'angelegt'}`,
      nowIso,
    ),
  );
}

export function removePerson(data: AppData, personId: string, nowIso: string): Result<AppData> {
  const p = data.persons.find((x) => x.id === personId);
  if (!p) return fail('bad-person');
  const next = {
    ...data,
    persons: data.persons.filter((x) => x.id !== personId),
    sanctionChecks: data.sanctionChecks.filter((c) => c.personId !== personId),
  };
  return ok(withLog(next, p.mandateId, 'person', `Person ${personId} entfernt`, nowIso));
}

/** Deletes a mandate with its persons and screening results once the retention period is over. */
export function deleteDueMandate(
  data: AppData,
  id: string,
  today: DateKey,
  nowIso: string,
): Result<AppData> {
  const m = data.mandates.find((x) => x.id === id);
  if (!m) return fail('bad-id');
  const due = retentionDueFrom(m.endedOn);
  if (due === null || due > today) return fail('bad-end');
  const personIds = new Set(data.persons.filter((p) => p.mandateId === id).map((p) => p.id));
  const next: AppData = {
    ...data,
    mandates: data.mandates.filter((x) => x.id !== id),
    persons: data.persons.filter((p) => p.mandateId !== id),
    sanctionChecks: data.sanctionChecks.filter((c) => !personIds.has(c.personId)),
  };
  return ok(withLog(next, id, 'delete', 'Mandat nach Aufbewahrungsfrist gelöscht', nowIso));
}

/** Ticks or unticks one checklist item of a yearly audit (not possible once that year is closed). */
export function setAuditTick(
  data: AppData,
  year: string,
  itemId: string,
  checked: boolean,
  nowIso: string,
): Result<AppData> {
  if (!/^\d{4}$/.test(year)) return fail('bad-date');
  if (!AUDIT_CHECKLIST_IDS.includes(itemId)) return fail('bad-status');
  if (data.auditsClosed[year] !== undefined) return fail('bad-status');
  const old = data.auditTicks?.[year] ?? [];
  const list = checked ? [...new Set([...old, itemId])] : old.filter((i) => i !== itemId);
  const next = { ...data, auditTicks: { ...data.auditTicks, [year]: list } };
  return ok(
    withLog(
      next,
      null,
      'audit-tick',
      `Prüfpunkt ${itemId} ${checked ? 'gesetzt' : 'zurückgenommen'}`,
      nowIso,
    ),
  );
}

/** Closes a yearly audit; only with empty exception lists, no open yellow/red screening result and every checklist item ticked. */
export function closeAudit(
  data: AppData,
  year: string,
  today: DateKey,
  nowIso: string,
): Result<AppData> {
  if (!/^\d{4}$/.test(year)) return fail('bad-date');
  if (!isDateKey(today)) return fail('bad-date');
  if (!auditIsClean(auditExceptions(data.mandates, today, data.groups))) return fail('bad-status');
  if (data.sanctionChecks.some(isOpenSanction)) return fail('bad-status');
  const ticked = data.auditTicks?.[year] ?? [];
  if (!AUDIT_CHECKLIST_IDS.every((id) => ticked.includes(id))) return fail('bad-status');
  const next = { ...data, auditsClosed: { ...data.auditsClosed, [year]: today } };
  return ok(withLog(next, null, 'audit-close', `Prüfung ${year} abgeschlossen`, nowIso));
}
