import { useMemo, useState, type ReactNode } from 'react';

export type SortValue = string | number | boolean | null | undefined;
export type Accessors<T> = Record<string, (row: T) => SortValue>;
export interface SortState { key: string; dir: 1 | -1 }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareValues(a: SortValue, b: SortValue) {
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1; // empty always last
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b);
  return collator.compare(String(a), String(b));
}

/** Click a column header to sort by it; click again to reverse. Empty values stay at the bottom. */
export function useSort<T>(rows: T[], accessors: Accessors<T>, initial: SortState | null = null) {
  const [sort, setSort] = useState<SortState | null>(initial);
  const sorted = useMemo(() => {
    const get = sort ? accessors[sort.key] : undefined;
    if (!sort || !get) return rows;
    return rows
      .map((row, index) => ({ row, index, value: get(row) }))
      .sort((x, y) => {
        const emptyX = x.value === null || x.value === undefined || x.value === '';
        const emptyY = y.value === null || y.value === undefined || y.value === '';
        if (emptyX || emptyY) return emptyX === emptyY ? x.index - y.index : emptyX ? 1 : -1;
        return compareValues(x.value, y.value) * sort.dir || x.index - y.index;
      })
      .map((x) => x.row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort?.key, sort?.dir]);

  const toggle = (key: string) => setSort((s) => (s?.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: 1 }));

  /** Header label that sorts when clicked. Use inside a <th> or any header cell. */
  const by = (key: string, label: ReactNode) => {
    const active = sort?.key === key;
    return (
      <button type="button" className={'sort-btn' + (active ? ' active' : '')} onClick={(e) => { e.stopPropagation(); toggle(key); }}>
        {label}<span className="sort-ind" aria-hidden>{active ? (sort!.dir === 1 ? '▲' : '▼') : '↕'}</span>
      </button>
    );
  };

  return { sorted, sort, setSort, by };
}

/** Small "Sort by" dropdown for card lists. */
export function SortSelect({ options, sort, onChange, label = 'Sort by' }: { options: [string, string][]; sort: SortState | null; onChange: (s: SortState) => void; label?: string }) {
  const value = sort ? `${sort.key}:${sort.dir}` : '';
  return (
    <label className="sort-select">
      <span>{label}</span>
      <select value={value} onChange={(e) => { const [key, dir] = e.target.value.split(':'); onChange({ key, dir: Number(dir) as 1 | -1 }); }}>
        {options.flatMap(([key, text]) => [
          <option key={key + ':1'} value={key + ':1'}>{text} ▲</option>,
          <option key={key + ':-1'} value={key + ':-1'}>{text} ▼</option>,
        ])}
      </select>
    </label>
  );
}
