// A scroll box that draws only the rows in view (fixed row height), for lists of tens of thousands of rows.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { windowRange } from './viewmodel/mandateList.ts';

export function Windowed<T>({
  items,
  rowHeight,
  label,
  testId,
  renderRow,
}: {
  items: readonly T[];
  rowHeight: number;
  label: string;
  testId: string;
  renderRow: (item: T, position: number) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(520);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight || 520);
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const w = windowRange({
    total: items.length,
    rowHeight,
    scrollTop,
    viewportHeight: height,
  });
  return (
    <div
      ref={box}
      className="mlist"
      data-testid={testId}
      tabIndex={0}
      aria-label={label}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <ul
        role="list"
        style={{ height: w.totalHeight, paddingTop: w.padTop }}
        className="mlist-inner"
      >
        {items.slice(w.start, w.end).map((item, i) => renderRow(item, w.start + i + 1))}
      </ul>
    </div>
  );
}
