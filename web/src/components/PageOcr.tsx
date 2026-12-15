import { useRef, useState } from 'react';
import { Check, Copy, ScanText, X } from 'lucide-react';
import type { PageView } from '../../../contracts/v02.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

// The reader keys this component by conversation, source version and page.
// Keep the transcription out of the document, workspace saves and chat context.
export function PageOcr({ view }: { view: PageView }) {
  const host = useWorkbenchStore((s) => s.host);
  const conversationId = useWorkbenchStore((s) => s.conversationId);
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const resultRef = useRef<HTMLDivElement>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const { resourceId, revision, page } = view;
  const scan = view.status === 'image_only';

  async function recognize() {
    if (!host.ocrPage) return;
    setBusy(true);
    setError('');
    setCopyStatus('idle');
    try {
      const result = await host.ocrPage(conversationId, { resourceId, revision, page }, language || undefined);
      setText(result.text);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '本页识别失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('copied');
    } catch {
      if (resultRef.current) window.getSelection()?.selectAllChildren(resultRef.current);
      setCopyStatus('failed');
    }
  }

  return (
    <section data-page-ocr aria-label={`第 ${page} 页本地文字识别`}>
      <div className="px-figure-box__head">
        {text ? (
          <>
            <strong>第 {page} 页识别文字，请核对原图</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="px-btn" onClick={copy}>
                {copyStatus === 'copied' ? <Check size={14} /> : <Copy size={14} />}
                {copyStatus === 'copied' ? '已复制' : '复制文字'}
              </button>
              <button type="button" className="px-icon-btn" aria-label="关闭识别结果" onClick={() => setText('')}>
                <X size={15} />
              </button>
            </div>
          </>
        ) : (
          <>
            <span>第 {page} 页 · {scan ? '扫描图像，无文字层' : '本地识别'}</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="px-select"
                aria-label="识别语言"
                value={language}
                disabled={busy}
                onChange={(event) => setLanguage(event.target.value)}
              >
                <option value="">默认语言</option>
                <option value="zh-CN">简体中文</option>
                <option value="en-US">英语</option>
                <option value="ja">日语</option>
              </select>
              <button
                type="button"
                className={scan ? 'px-btn px-btn--primary' : 'px-btn'}
                onClick={recognize}
                disabled={busy}
              >
                <ScanText size={15} />
                {busy ? '本地识别中…' : '识别本页文字'}
              </button>
            </div>
          </>
        )}
      </div>
      {error && <div role="alert" className="px-limit-box">{error}</div>}
      {text && (
        <>
          {copyStatus === 'failed' && (
            <div role="status" className="px-limit-box">无法写入剪贴板，请按 Ctrl+C 复制选中的文字。</div>
          )}
          <div
            ref={resultRef}
            role="region"
            tabIndex={0}
            aria-label="识别结果"
            style={{
              maxHeight: '30vh', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
              padding: '10px 14px', userSelect: 'text', fontSize: 14, lineHeight: 1.75,
              borderBottom: '1px solid var(--desk-paper-border)',
            }}
          >
            {text}
          </div>
        </>
      )}
    </section>
  );
}
