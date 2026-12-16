import { BookOpen } from 'lucide-react';
import type { Anchor } from '../../../contracts/v0.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { findSource } from '../state/workbenchStore.ts';

export function CitationButton({ anchor, compact = false }: { anchor: Anchor; compact?: boolean }) {
  const jumpToCitation = useWorkbenchStore(s => s.jumpToCitation);
  const doc = useWorkbenchStore(s => findSource(s, anchor));
  const title = doc?.title;
  const name = title && title !== anchor.resourceId ? title : '资料 ' + anchor.resourceId.slice(0, 6);
  const chars = Array.from(name.replace(/\.(pdf|md|txt)$/i, ''));
  const limit = compact ? 8 : 15;
  const shortName = chars.length <= limit ? chars.join('')
    : chars.slice(0, limit - 5).join('') + '…' + chars.slice(-4).join('');
  const pdf = doc && ('format' in doc ? doc.format === 'pdf' : /\.pdf$/i.test(doc.title));
  const imageLabel = !anchor.quote && pdf ? (anchor.region ? ' · 局部' : ' · 原图') : '';

  return (
    <button
      type="button"
      className="px-cite-btn"
      title={`《${name}》第 ${anchor.page} 页${anchor.quote ? '：' + anchor.quote : imageLabel}`}
      onClick={() => void jumpToCitation(anchor)}
    >
      <BookOpen size={12} />
      <span>{!compact && '回到原文 · '}{shortName} · 第 {anchor.page} 页{imageLabel}</span>
    </button>
  );
}
