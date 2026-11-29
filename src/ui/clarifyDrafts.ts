// Drafts of the reasons typed on "Klären > Beziehungen": module memory only (not in the stored state, not in localStorage). They
// survive a change of page inside the app, not a reload (a `beforeunload` warning is armed while one is not empty). Locking the
// app clears them. No domain logic: the reason is checked by src/logic/edit.ts (`checkEditReason`) when the action is saved.
const drafts = new Map<string, string>();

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

/** Number of drafts with text. */
export const clarifyDraftCount = (): number =>
  [...drafts.values()].filter((t) => t.trim() !== '').length;

export const getClarifyDraft = (key: string): string => drafts.get(key) ?? '';

export function setClarifyDraft(key: string, text: string): void {
  if (text.trim() === '') drafts.delete(key);
  else drafts.set(key, text);
  arm(drafts.size > 0);
}

export function clearClarifyDrafts(): void {
  drafts.clear();
  arm(false);
}
