// "Remember the last page": rad-navi v0.1.1 has no `rememberKey`; it offers `startNode` and `onOpenChange`, so the app keeps
// the node id itself. It is a per-viewer convenience (a page id, no client data), so localStorage is fine; everything is
// wrapped because storage can be missing or throw (private window, blocked site data).
const KEY = 'gwg-last-page';

export function readLastPage(): string | undefined {
  try {
    const v = localStorage.getItem(KEY);
    return v === null || v === '' ? undefined : v;
  } catch {
    return undefined;
  }
}

export function writeLastPage(node: string | null): void {
  try {
    if (node === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, node);
  } catch {
    // not remembered: harmless
  }
}
