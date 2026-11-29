// The notice bar over the navigation: never silent. Only things that need the user's eye are shown.
import { useState, type ReactNode } from 'react';
import type { Snapshot } from './state/controller.ts';
import { NOTICE_TEXTS as N, REASON_TEXTS, SCREEN_TEXTS } from './texts.ts';

export interface NoticesProps {
  readonly snapshot: Snapshot;
  readonly tabLockUnavailable: boolean;
  readonly onDismissSaveError: () => void;
  readonly onDismissRecovered: () => void;
  readonly onDismissLeftovers: () => void;
}

export function Notices({
  snapshot: s,
  tabLockUnavailable,
  onDismissSaveError,
  onDismissRecovered,
  onDismissLeftovers,
}: NoticesProps) {
  const [tabHintRead, setTabHintRead] = useState(false);
  const items: ReactNode[] = [];
  if (s.recoveredFrom) {
    items.push(
      <div key="recovered" role="alert" className="notice notice-warn">
        <p>
          <strong>{N.prefixAlert}</strong> <strong>{N.recoveredTitle}.</strong>{' '}
          {N.recovered(s.recoveredFrom.generation, REASON_TEXTS[s.recoveredFrom.reason])}
        </p>
        <button type="button" className="btn" onClick={onDismissRecovered}>
          {N.read}
        </button>
      </div>,
    );
  }
  if (s.saveError) {
    items.push(
      <div key="save-error" role="alert" className="notice notice-error">
        <p>
          <strong>{N.prefixError}</strong> <strong>{N.saveErrorTitle}.</strong>{' '}
          {REASON_TEXTS[s.saveError]} {N.saveErrorKept}
        </p>
        <button type="button" className="btn" onClick={onDismissSaveError}>
          {N.close}
        </button>
      </div>,
    );
  }
  if (s.leftovers > 0) {
    items.push(
      <div key="leftovers" role="status" className="notice notice-info">
        <p>
          <strong>{N.prefixInfo}</strong> <strong>{N.leftoversTitle}.</strong>{' '}
          {N.leftovers(s.leftovers)}
        </p>
        <button type="button" className="btn" onClick={onDismissLeftovers}>
          {N.close}
        </button>
      </div>,
    );
  }
  if (tabLockUnavailable && !tabHintRead) {
    items.push(
      <div key="tab" role="status" className="notice notice-info">
        <p>
          <strong>{N.prefixInfo}</strong> {SCREEN_TEXTS.tabUnavailableHint}
        </p>
        <button type="button" className="btn" onClick={() => setTabHintRead(true)}>
          {N.read}
        </button>
      </div>,
    );
  }
  if (items.length === 0) return null;
  return <div className="notices">{items}</div>;
}
