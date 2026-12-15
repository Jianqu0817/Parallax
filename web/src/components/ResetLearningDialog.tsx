import { useEffect, useRef, useState } from 'react';
import { loadPreferences, updateStoredPreferences } from '../state/preferences.ts';

interface ResetProps {
  reset: () => Promise<void>;
  close: () => void;
}

export function ResetLearningDialog({ reset, close }: ResetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canReset = !busy && confirmation === '清空';

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function confirmReset() {
    if (!canReset) return;
    setBusy(true);
    setError('');
    const { customSpaces, layoutPresetsByWorkspace } = loadPreferences();
    updateStoredPreferences({ customSpaces: [], layoutPresetsByWorkspace: {} });
    try {
      await reset();
    } catch (err) {
      updateStoredPreferences({ customSpaces, layoutPresetsByWorkspace });
      const message = err instanceof Error ? err.message : '清空失败，请重试。';
      setError(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="px-modal px-discussion" aria-label="清空学习记录"
      onClose={close} onCancel={(event) => { if (busy) event.preventDefault(); }}
      onKeyDown={(event) => event.stopPropagation()}>
      <header><strong>清空所有学习记录？</strong></header>
      <div style={{ lineHeight: 1.75 }}>
        所有空间的对话、资料副本、笔记、记忆、学习进度和研究记录都会移入本机数据目录下的「学习记录备份」。工作台将重新打开。
      </div>
      <strong>保留模型配置、密钥和外部原件。</strong>
      <label className="px-assess-field">
        <span>请输入「清空」确认</span>
        <input type="text" className="px-custom-instr" autoComplete="off"
          value={confirmation} disabled={busy} onChange={(event) => setConfirmation(event.target.value)} />
      </label>
      {error && <div role="alert" style={{ color: 'var(--color-danger)' }}>{error}</div>}
      <footer style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="px-btn" disabled={busy} onClick={close}>取消</button>
        <button type="button" className="px-btn px-btn--danger" disabled={!canReset}
          onClick={() => void confirmReset()}>
          {busy ? '正在备份…' : '备份并清空'}
        </button>
      </footer>
    </dialog>
  );
}
