import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessagesSquare, X } from 'lucide-react';
import type { DiscussionState } from '../../../contracts/rc2.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { BrandSpinner } from './BrandSpinner.tsx';

export function DiscussionButton() {
  const available = useWorkbenchStore((s) => !!s.host.getDiscussion);
  const id = useWorkbenchStore((s) => s.conversationId);
  const busy = useWorkbenchStore((s) => s.openingConversation || !!s.activeTurnId);
  const [openFor, setOpenFor] = useState<string | null>(null);

  if (!available || !id) return null;
  return (
    <>
      <button type="button" className="px-btn" disabled={busy} aria-haspopup="dialog"
        title={busy ? '本轮结束后可查看' : '查看或纠正小Z正在跟进的问题'}
        onClick={() => setOpenFor(id)}>
        <MessagesSquare size={13} />
        <span>当前讨论</span>
      </button>
      {openFor === id && createPortal(
        <DiscussionDialog id={id} close={() => setOpenFor(null)} />,
        document.body,
      )}
    </>
  );
}

function DiscussionDialog({ id, close }: { id: string; close: () => void }) {
  const host = useWorkbenchStore((s) => s.host);
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<DiscussionState>();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    host.getDiscussion?.(id).then((result) => {
      if (!active) return;
      setState(result);
      setDraft(result.correction);
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : '读取讨论失败');
    });
    return () => { active = false; };
  }, [host, id]);

  async function save() {
    if (!host.correctDiscussion || saving) return;
    setError('');
    setSaving(true);
    try {
      const result = await host.correctDiscussion(id, draft.trim());
      setState(result);
      setDraft(result.correction);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存纠正失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog className="px-modal px-discussion" aria-label="当前讨论" ref={dialog}
      onCancel={(event) => { if (saving) event.preventDefault(); }} onClose={close}
      onKeyDown={(event) => event.stopPropagation()}>
      <header>
        <strong>当前讨论</strong>
        <button type="button" className="px-icon-btn" disabled={saving} aria-label="关闭当前讨论"
          onClick={() => dialog.current?.close()}>
          <X size={15} />
        </button>
      </header>
      {!state && !error && <BrandSpinner label="正在读取讨论…" />}
      {state && (
        <>
          <div className="px-discussion__body">{state.discussion || '还没有跟进中的问题。'}</div>
          {host.correctDiscussion ? (
            <label>
              我的纠正
              <textarea className="px-custom-instr" rows={3} value={draft} disabled={saving}
                placeholder="补充正在研究的问题、已给的提示或关联材料…"
                onChange={(event) => { setDraft(event.target.value); setSaved(false); }} />
            </label>
          ) : state.correction && <div className="px-discussion__body">我的纠正：{state.correction}</div>}
          <details>
            <summary>高级详情</summary>
            <dl>
              <dt>估算输入</dt><dd>{tokenCount(state.estimatedInput)}</dd>
              <dt>保留原文</dt><dd>{state.keptFrom ? '从 ' + state.keptFrom + ' 起' : '未记录起点'}</dd>
              <dt>上一轮实际生成上限</dt><dd>{tokenCount(state.maxOutput)}</dd>
              <dt>实际输入</dt><dd>{tokenCount(state.inputTokens)}</dd>
              <dt>实际输出</dt><dd>{tokenCount(state.outputTokens)}</dd>
              <dt>停止原因</dt><dd>{state.stopReason || '未记录'}</dd>
            </dl>
          </details>
        </>
      )}
      {error && <div role="alert" className="px-error-box">{error}</div>}
      {state && host.correctDiscussion && (
        <footer>
          <span role="status">{saved && (state.correction ? '已保存纠正' : '已清除纠正')}</span>
          <button type="button" className="px-btn px-btn--primary"
            disabled={saving || draft.trim() === state.correction} onClick={() => void save()}>
            {saving ? '保存中…' : state.correction && !draft.trim() ? '清除纠正' : '保存纠正'}
          </button>
        </footer>
      )}
    </dialog>
  );
}

function tokenCount(value?: number) {
  return value == null ? '未记录' : value.toLocaleString('en-US') + ' tokens';
}
