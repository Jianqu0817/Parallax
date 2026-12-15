import { useState } from 'react';
import { ArrowLeft, Presentation, Sparkles } from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { MarkdownText } from './MarkdownText.tsx';

export function BlackboardPanel() {
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);
  const boardBlocks = useWorkbenchStore((s) => s.boardBlocks);
  const highlightedBlockId = useWorkbenchStore((s) => s.highlightedBlockId);
  const readingBookmark = useWorkbenchStore((s) => s.readingBookmark);
  const source = useWorkbenchStore((s) => s.source);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const returnToBookmark = useWorkbenchStore((s) => s.returnToBookmark);

  const [surface, setSurface] = useState<'chalk' | 'paper'>('chalk');

  return (
    <div className="px-board-wrap">
      <div className="px-chalkboard" data-surface={surface}>
        <div className="px-chalkboard__head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Presentation
              size={16}
              style={{ color: surface === 'chalk' ? 'var(--chalk-accent)' : 'var(--color-accent-ink)' }}
            />
            <strong style={{ fontSize: 14 }}>板书 · Praxis</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="px-btn"
              style={
                surface === 'chalk'
                  ? { color: 'var(--chalk-ink)', borderColor: 'var(--chalk-rule)' }
                  : undefined
              }
              onClick={() => setSurface((s) => (s === 'chalk' ? 'paper' : 'chalk'))}
            >
              {surface === 'chalk' ? '切换纸面' : '切换黑板'}
            </button>
            {source && (
              <button
                type="button"
                className="px-btn"
                style={
                  surface === 'chalk'
                    ? { color: 'var(--chalk-ink)', borderColor: 'var(--chalk-rule)' }
                    : undefined
                }
                onClick={() => {
                  if (readingBookmark) {
                    void returnToBookmark();
                  } else {
                    setWorkspaceTab('reader');
                  }
                }}
              >
                <ArrowLeft size={13} />
                <span>回看原文{readingBookmark ? `（第 ${readingBookmark.page} 页）` : ''}</span>
              </button>
            )}
          </div>
        </div>

        {boardOrder.length === 0 ? (
          <div
            style={{
              padding: '26px 14px',
              textAlign: 'center',
              color: surface === 'chalk' ? 'var(--chalk-mute)' : 'var(--desk-paper-muted)',
              fontSize: 13.5,
            }}
          >
            <Sparkles size={17} style={{ marginBottom: 8, opacity: 0.8 }} />
            <div>当前尚无板书推演。向小Z 提问或触发辨析检验时，关键推导与结构图会整理到这里。</div>
          </div>
        ) : (
          boardOrder.map((blockId, idx) => {
            const block = boardBlocks[blockId];
            if (!block) return null;
            return (
              <section
                key={blockId}
                className="px-chalk-block"
                data-board-id={blockId}
                data-highlighted={highlightedBlockId === blockId ? 'true' : undefined}
              >
                <div className="px-chalk-block__meta">
                  <span>板书 {idx + 1}</span>
                </div>
                <div className="px-msg-ai__body">
                  <MarkdownText source={block.markdown} />
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
