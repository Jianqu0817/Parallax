import { useEffect, useRef, useState } from 'react';
import { BookOpen, BookmarkCheck, Highlighter, NotebookPen, Plus, Scale, Trash2 } from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

export function NotesPanel() {
  const host = useWorkbenchStore((s) => s.host);
  const localNotes = useWorkbenchStore((s) => s.localNotes);
  const readerHighlights = useWorkbenchStore((s) => s.readerHighlights);
  const selectedAnchor = useWorkbenchStore((s) => s.selectedAnchor);
  const source = useWorkbenchStore((s) => s.source);
  const currentPage = useWorkbenchStore((s) => s.currentPage);
  const addLocalNote = useWorkbenchStore((s) => s.addLocalNote);
  const markNoteSavedToMemory = useWorkbenchStore((s) => s.markNoteSavedToMemory);
  const removeReaderHighlight = useWorkbenchStore((s) => s.removeReaderHighlight);
  const dispatchMemoryAction = useWorkbenchStore((s) => s.dispatchMemoryAction);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);
  const goToPage = useWorkbenchStore((s) => s.goToPage);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const createDialectica = useWorkbenchStore((s) => s.createDialectica);

  const [draftNote, setDraftNote] = useState('');
  const focusedNoteId = useWorkbenchStore((s) => s.focusedNoteId);
  const focusedNote = useRef<HTMLElement>(null);
  useEffect(() => {
    focusedNote.current?.scrollIntoView({ block: 'center' });
  }, [focusedNoteId]);

  return (
    <div className="px-dialectica">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <NotebookPen size={16} style={{ color: 'var(--color-accent-ink)' }} />
          <strong style={{ fontSize: 15 }}>视差手稿 · Grundrisse</strong>
        </div>
        <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
          区分本地草稿与获准写入的长期记忆
        </span>
      </div>

      <div className="px-dia-compose">
        <textarea
          aria-label="新增手稿笔记"
          placeholder="记下阅读推演、疑问或批注（仅留在本地草稿，不会主动发送）…"
          value={draftNote}
          onChange={(e) => setDraftNote(e.target.value)}
        />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            {selectedAnchor
              ? `锚定《${source?.title ?? '当前资料'}》第 ${selectedAnchor.page} 页`
              : source
                ? `锚定《${source.title}》第 ${currentPage} 页`
                : '自由手稿草稿'}
          </span>
          <button
            type="button"
            className="px-btn px-btn--primary"
            disabled={!draftNote.trim()}
            onClick={() => {
              addLocalNote(draftNote, selectedAnchor);
              setDraftNote('');
            }}
          >
            <Plus size={13} />
            <span>记入本地草稿</span>
          </button>
        </div>
      </div>

      {readerHighlights.length > 0 && (
        <section className="px-dia-card" aria-label="原文高亮">
          <div className="px-dia-card__header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Highlighter size={13} style={{ color: 'var(--color-warning)' }} />
              原文高亮 ({readerHighlights.length})
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {readerHighlights.map((hl) => (
              <div
                key={hl.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--desk-paper-subtle)',
                  fontSize: 12.5,
                }}
              >
                <span style={{ flex: 1 }}>
                  第 {hl.page} 页：「{hl.quote}」
                </span>
                <button
                  type="button"
                  className="px-cite-btn"
                  onClick={() =>
                    void jumpToCitation({
                      resourceId: hl.resourceId,
                      revision: hl.revision,
                      page: hl.page,
                      quote: hl.quote,
                    })
                  }
                >
                  <BookOpen size={11} />
                  <span>回看</span>
                </button>
                <button
                  type="button"
                  className="px-icon-btn"
                  aria-label="移除高亮"
                  onClick={() => removeReaderHighlight(hl.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {localNotes.length === 0 ? (
        <div className="px-dia-panel" style={{ padding: 16 }}>
          尚无手稿。在阅读区划选句子点「摘录笔记」，或在此写下自己的推演。
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {localNotes.map((note) => (
            <article
              key={note.id}
              className="px-dia-card"
              ref={note.id === focusedNoteId ? focusedNote : undefined}
              style={note.id === focusedNoteId ? { outline: '2px solid var(--color-accent-ink)' } : undefined}
            >
              <div className="px-dia-card__header">
                <span>
                  {note.sourceTitle ? `《${note.sourceTitle}》` : ''}
                  {note.page ? `第 ${note.page} 页` : '自由手稿'}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="px-stage-pill" data-stage={note.savedToMemory ? 'verified' : 'registered'}>
                    {note.savedToMemory ? '已写入记忆' : '本地草稿'}
                  </span>
                  {note.page && (
                    <button
                      type="button"
                      className="px-cite-btn"
                      onClick={() => {
                        if (note.resourceId && note.revision) {
                          void jumpToCitation({
                            resourceId: note.resourceId,
                            revision: note.revision,
                            page: note.page!,
                            quote: note.quote ?? '',
                          });
                        } else {
                          setWorkspaceTab('reader');
                          void goToPage(note.page!);
                        }
                      }}
                    >
                      <BookOpen size={11} />
                      <span>回到第 {note.page} 页</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="px-btn"
                    style={{ minHeight: 24, padding: '0 8px' }}
                    onClick={() =>
                      createDialectica(
                        note.text,
                        note.resourceId && note.revision && note.page
                          ? {
                              resourceId: note.resourceId,
                              revision: note.revision,
                              page: note.page,
                              quote: note.quote ?? '',
                            }
                          : undefined,
                      )
                    }
                  >
                    <Scale size={11} />
                    <span>送去辨析</span>
                  </button>
                  {host.updateMemory && !note.savedToMemory && (
                    <button
                      type="button"
                      className="px-btn"
                      style={{ minHeight: 24, padding: '0 8px' }}
                      onClick={() => {
                        void dispatchMemoryAction({
                          type: 'save',
                          item: {
                            kind: 'idea',
                            text: note.text,
                            ...(note.resourceId && note.revision && note.page
                              ? {
                                  anchor: {
                                    resourceId: note.resourceId,
                                    revision: note.revision,
                                    page: note.page,
                                    quote: note.quote ?? '',
                                  },
                                }
                              : {}),
                          },
                        }).then(() => markNoteSavedToMemory(note.id));
                      }}
                    >
                      <BookmarkCheck size={11} />
                      <span>写入记忆</span>
                    </button>
                  )}
                </div>
              </div>
              {note.quote && <div className="px-msg-user__quote">「{note.quote}」</div>}
              <div style={{ fontSize: 13.5, lineHeight: 1.65 }}>{note.text}</div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
