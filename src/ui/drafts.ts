// Drafts of the yearly audit (round 29): reasons the user has started to type live in this module (memory of the page), NOT in the
// stored state, NOT in localStorage. They survive a change of page inside the app, never a reload (a `beforeunload` warning is
// active while a draft is not empty). Locking the app clears them. No domain logic: the reasons are checked by src/logic/audit.ts
// when the audit is closed.
import type { AuditReasons } from '../logic/index.ts';

export interface AuditDraft {
  reasons: AuditReasons;
  stichtag: string | null;
  fill: string;
  /** The tick "gerechnet mit dem heute gespeicherten Stand" for a reference date in the past. */
  pastAck: boolean;
}

const EMPTY: AuditDraft = { reasons: {}, stichtag: null, fill: '', pastAck: false };
let draft: AuditDraft = EMPTY;

/** Number of reasons with text (blank ones do not count). */
export function draftCount(d: AuditDraft = draft): number {
  return Object.values(d.reasons).filter((t) => typeof t === 'string' && t.trim() !== '').length;
}

/** Does anything typed exist that a reload would lose? */
export const hasDrafts = (d: AuditDraft = draft): boolean =>
  draftCount(d) > 0 || d.fill.trim() !== '';

const warn = (e: BeforeUnloadEvent) => {
  e.preventDefault();
  e.returnValue = '';
};
let armed = false;

function arm(on: boolean): void {
  if (typeof window === 'undefined' || on === armed) return;
  armed = on;
  if (on) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
}

export const getDraft = (): AuditDraft => draft;

export function setDraft(next: AuditDraft): void {
  draft = next;
  arm(hasDrafts(next));
}

/** Discards everything (button "Entwürfe verwerfen", after closing an audit, when the app is locked). */
export function clearDrafts(): void {
  setDraft(EMPTY);
}
