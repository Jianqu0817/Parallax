import { useLayoutEffect, useRef } from 'react';
import { ArrowDownToLine, ArrowUpToLine, History, X } from 'lucide-react';
import type { TurnRecord } from '../host/eventReducer.ts';
import { MarkdownText } from './MarkdownText.tsx';

// Find the visible line in the rendered prose without splitting a Markdown list or paragraph.
function locateLine(article: Element, line: string) {
  const answer = article.querySelector('.vn-history__line:last-child > div');
  if (!answer) return;
  const needle = line.replace(/[*_#`]/g, '').trim().split(/[，。！？；]/).sort((a, b) => b.length - a.length)[0];
  if (!needle) return;
  const walker = document.createTreeWalker(answer, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const exact = node.data.indexOf(line);
    const start = exact >= 0 ? exact : node.data.indexOf(needle);
    if (start < 0) continue;
    const range = new Range();
    range.setStart(node, start);
    range.setEnd(node, start + (exact >= 0 ? line.length : needle.length));
    return range;
  }
}

export function ClassroomHistory({ turns, close, detail, current }: {
  turns: TurnRecord[]; close(): void; detail?: string; current?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const latest = log.current?.lastElementChild;
    latest?.scrollIntoView({ block: 'start' });
    if (detail) latest?.querySelector('[data-detail]')?.scrollIntoView({ block: 'center' });
    const range = current && latest ? locateLine(latest, current) : undefined;
    if (range && log.current) {
      const rect = log.current.getBoundingClientRect();
      log.current.scrollTop += range.getBoundingClientRect().top - rect.top - rect.height * 0.38;
      CSS.highlights.set('classroom-line', new Highlight(range));
    }
    return () => {
      CSS.highlights.delete('classroom-line');
      element.close();
    };
  }, [detail, current]);
  return <dialog ref={dialog} className="vn-history" aria-label="全局浏览"
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="vn-history__sheet">
      <header>
        <History size={19} /><strong>全局浏览</strong>
        <span>本次对话 · {turns.length} 轮</span>
        <button type="button" className="vn-hud__button" aria-label="回到开头"
          onClick={() => log.current?.scrollTo({ top: 0 })}><ArrowUpToLine size={16} /></button>
        <button type="button" className="vn-hud__button" aria-label="跳到最新"
          onClick={() => log.current?.scrollTo({ top: log.current.scrollHeight })}><ArrowDownToLine size={16} /></button>
        <button type="button" className="vn-hud__button" onClick={close}><X size={16}/>返回课堂</button>
      </header>
      <div ref={log} className="vn-history__log" tabIndex={0}>
        {!turns.length && <p>提问后，你和小Z的对话会出现在这里。</p>}
        {turns.map(({ turn, text, status, endReason }, index) => {
          const start = detail && index === turns.length - 1 ? text.indexOf(detail) : -1;
          return <article key={turn.turnId}>
            <div className="vn-history__line">
              <strong>我</strong><div style={{ whiteSpace: 'pre-wrap' }}>{turn.text}</div>
            </div>
            <div className="vn-history__line">
              <strong>小Z</strong>
              <div>
                {start >= 0 && detail ? <>
                  <MarkdownText source={text.slice(0, start)} links="desktop" />
                  <div data-detail><MarkdownText source={detail} links="desktop" /></div>
                  <MarkdownText source={text.slice(start + detail.length)} links="desktop" />
                </> : <MarkdownText source={text} links="desktop" />}
                {status !== 'completed' && <small>{endReason || (status === 'awaiting_approval' ? '等待确认' : '正在回答…')}</small>}
              </div>
            </div>
          </article>;
        })}
      </div>
    </div>
  </dialog>;
}
