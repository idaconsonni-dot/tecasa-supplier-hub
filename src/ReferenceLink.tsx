import type { ReactNode } from 'react';
import { useStore } from './store';

export function ReferenceLink({ itemCode, children, className }: { itemCode: string; children?: ReactNode; className?: string }) {
  const store = useStore();
  const url = store.catalog.find((item) => item.item_code === itemCode)?.drawing_url;
  if (!url) return <span className={className} title="Drawing link pending">{children ?? itemCode}</span>;
  return (
    <a className={className ? `reference-link ${className}` : 'reference-link'} href={url} target="_blank" rel="noreferrer" title="Open drawing in SharePoint">
      {children ?? itemCode} <span aria-hidden="true">↗</span>
    </a>
  );
}
