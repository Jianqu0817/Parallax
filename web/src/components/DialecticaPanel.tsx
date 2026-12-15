import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  GitCompare,
  Lock,
  Plus,
  Scale,
  Sparkles,
} from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { dialecticaOrigin } from '../state/workbenchStore.ts';
import { BrandSpinner } from './BrandSpinner.tsx';
import { MarkdownText } from './MarkdownText.tsx';

export function DialecticaPanel() {
  const items = useWorkbenchStore((s) => s.dialecticaItems);
  const activeId = useWorkbenchStore((s) => s.activeDialecticaId);
  const selectedAnchor = useWorkbenchStore((s) => s.selectedAnchor);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const readingBookmark = useWorkbenchStore((s) => s.readingBookmark);
  const source = useWorkbenchStore((s) => s.source);
  const documents = useWorkbenchStore((s) => s.libraryDocs);
  const tabs = useWorkbenchStore((s) => s.openTabs);

  const createDialectica = useWorkbenchStore((s) => s.createDialectica);
  const setActiveDialectica = useWorkbenchStore((s) => s.setActiveDialectica);
  const runDialecticaCompare = useWorkbenchStore((s) => s.runDialecticaCompare);
  const addDialecticaRevision = useWorkbenchStore((s) => s.addDialecticaRevision);
  const setDialecticaStatus = useWorkbenchStore((s) => s.setDialecticaStatus);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);
  const returnToBookmark = useWorkbenchStore((s) => s.returnToBookmark);

  const [newClaim, setNewClaim] = useState('');
  const [revisionText, setRevisionText] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const active = items.find((item) => item.id === activeId) ?? items[0] ?? null;
  const comparison = useWorkbenchStore((s) => s.turns.find((record) => record.turn.turnId === active?.aiTurnId));
  const excerpt = active && dialecticaOrigin(active) === 'excerpt';
  const firstOpinion = excerpt && !active.revisions.length;
  const heading = excerpt ? '待核原文' : '我的判断';
  const judgment = comparison?.text || active?.aiJudgment;
  const legacySections: [string, string[]][] = active ? [
    ['共识', active.consensus],
    ['分歧', active.disputedPremises],
    ['支持', active.supportingEvidence.map((record) => record.text)],
    ['反例与边界', active.opposingEvidence.map((record) => record.text)],
    ['待验证', active.verificationQuestions],
  ] : [];

  const handleCreateAndCompare = async (runNow: boolean) => {
    const text = newClaim.trim();
    if (!text) return;
    const id = createDialectica(text, selectedAnchor, 'student');
    setNewClaim('');
    if (runNow) {
      await runDialecticaCompare(id);
    }
  };

  return (
    <div className="px-dialectica">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Scale size={16} style={{ color: 'var(--color-accent-ink)' }} />
          <strong style={{ fontSize: 15 }}>辨析 · Dialectica</strong>
          <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            分开保留原文、你的判断和小Z 的回答
          </span>
        </div>

        {(readingBookmark || source) && (
          <button type="button" className="px-btn" onClick={() => void returnToBookmark()}>
            <ArrowLeft size={13} />
            <span>返回阅读位置{readingBookmark ? `（第 ${readingBookmark.page} 页）` : ''}</span>
          </button>
        )}
      </div>

      <div className="px-dia-compose">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 13 }}>写下你的判断（原话独立锁定，不会被 AI 总结覆盖）</strong>
          {selectedAnchor && (
            <span className="px-chip">关联第 {selectedAnchor.page} 页选段</span>
          )}
        </div>
        <textarea
          aria-label="输入我的判断"
          placeholder="写下你的命题、猜想或反驳思路…"
          value={newClaim}
          onChange={(e) => setNewClaim(e.target.value)}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="px-btn px-btn--primary"
            disabled={!newClaim.trim() || !!activeTurnId}
            onClick={() => void handleCreateAndCompare(true)}
          >
            <GitCompare size={13} />
            <span>保存原话并进入辨析</span>
          </button>
          <button
            type="button"
            className="px-btn"
            disabled={!newClaim.trim()}
            onClick={() => void handleCreateAndCompare(false)}
          >
            <Plus size={13} />
            <span>仅保存我的原话</span>
          </button>
        </div>
      </div>

      {items.length > 1 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`px-btn ${active?.id === item.id ? 'px-btn--primary' : ''}`}
              onClick={() => setActiveDialectica(item.id)}
            >
              <span>
                {dialecticaOrigin(item) === 'excerpt' ? '原文' : '判断'} #{items.length - idx}：{item.originalClaim.slice(0, 16)}
                {item.originalClaim.length > 16 ? '…' : ''}
              </span>
            </button>
          ))}
        </div>
      )}

      {!active ? (
        <div className="px-dia-panel" style={{ padding: 18 }}>
          <strong>尚未开始辨析</strong>
          <span style={{ color: 'var(--color-ink-soft)' }}>
            写下自己的独立判断，或在阅读划选、对话回复中点击「辨析」。
          </span>
        </div>
      ) : (
        <>
          <div className="px-dia-columns">
            <section className="px-dia-card px-dia-card--mine" aria-label={heading}>
              <div className="px-dia-card__header">
                <span>{heading}</span>
                <span className="px-dia-lock-tag">
                  <Lock size={11} style={{ verticalAlign: 'text-bottom', marginRight: 3 }} />
                  {excerpt ? '资料摘录' : '原话已锁定'}
                </span>
              </div>
              <div
                style={{ fontSize: 14.5, lineHeight: 1.7, fontWeight: 500, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                data-testid="dialectica-original-claim"
              >
                {active.originalClaim}
              </div>
              {active.relatedAnchor && (
                <div>
                  <button
                    type="button"
                    className="px-cite-btn"
                    onClick={() => void jumpToCitation(active.relatedAnchor!)}
                  >
                    <BookOpen size={12} />
                    <span>查看关联原文 · 第 {active.relatedAnchor.page} 页</span>
                  </button>
                </div>
              )}

              {active.revisions.length > 0 && (
                <div
                  style={{
                    borderTop: '1px dashed var(--color-border-strong)',
                    paddingTop: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--color-ink-muted)' }}>
                    {excerpt ? '我的判断与修订' : '修订记录'}
                  </span>
                  {active.revisions.map((rev, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: 12.5,
                        padding: '6px 9px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--desk-paper-subtle)',
                      }}
                    >
                      <div>
                        <strong>{i === active.revisions.length - 1 ? '当前判断' : `第 ${i + 1} 版`}：</strong>
                        {rev.text}
                      </div>
                      {rev.note && (
                        <div style={{ color: 'var(--color-ink-muted)', marginTop: 2 }}>
                          {excerpt && i === 0 ? '判断依据' : '改判依据'}：{rev.note}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <button
                  type="button"
                  className="px-btn"
                  onClick={() => {
                    if (editingId !== active.id) {
                      setRevisionText('');
                      setRevisionNote('');
                    }
                    setEditingId(editingId === active.id ? null : active.id);
                  }}
                >
                  {firstOpinion ? '写下我的判断' : '记录认识修订'}
                </button>
                <button
                  type="button"
                  className="px-btn"
                  onClick={() => setDialecticaStatus(active.id, 'suspended')}
                >
                  {active.status === 'suspended' ? '已保留异议（暂存分歧）' : '保留异议 / 暂存分歧'}
                </button>
              </div>

              {editingId === active.id && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6 }}>
                  <input
                    className="px-custom-instr"
                    placeholder={firstOpinion ? '我对这段原文的判断…' : '修订后的陈述…'}
                    value={revisionText}
                    onChange={(e) => setRevisionText(e.target.value)}
                  />
                  <input
                    className="px-custom-instr"
                    placeholder={firstOpinion ? '判断依据' : '改判依据或新反例'}
                    value={revisionNote}
                    onChange={(e) => setRevisionNote(e.target.value)}
                  />
                  <button
                    type="button"
                    className="px-btn px-btn--primary"
                    disabled={!revisionText.trim()}
                    onClick={() => {
                      addDialecticaRevision(active.id, revisionText, revisionNote);
                      setRevisionText('');
                      setRevisionNote('');
                      setEditingId(null);
                    }}
                  >
                    {firstOpinion ? '保存判断（保留原文）' : '保存修订（保留原命题）'}
                  </button>
                </div>
              )}
            </section>

            <section className="px-dia-card px-dia-card--ai" aria-label="小Z 的独立判断">
              <div className="px-dia-card__header">
                <span>小Z 的独立判断</span>
                <button
                  type="button"
                  className="px-btn px-btn--primary"
                  disabled={active.status === 'comparing' || !!activeTurnId}
                  onClick={() => void runDialecticaCompare(active.id)}
                >
                  <Sparkles size={12} />
                  <span>
                    {active.status === 'comparing'
                      ? '正在对照…'
                      : judgment
                        ? '重新对照'
                        : '请求独立对照'}
                  </span>
                </button>
              </div>

              {active.status === 'comparing' ? (
                <BrandSpinner size={16} label="小Z 正在分析前提、反例与边界…" />
              ) : judgment ? (
                <div className="px-msg-ai__body">
                  {active.status === 'revised' && (
                    <p style={{ color: 'var(--color-ink-muted)' }}>这是上次的回答。重新对照时将使用当前判断和依据。</p>
                  )}
                  <MarkdownText source={judgment} links="desktop" />
                </div>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--color-ink-muted)', lineHeight: 1.6 }}>
                  {firstOpinion
                    ? '可以直接请小Z 核对这段原文，也可以先写下自己的判断。'
                    : '请求独立对照后，小Z 会结合依据分析当前判断的前提和边界。'}
                </div>
              )}

              {active.status !== 'comparing' && comparison && comparison.sources.length > 0 && (
                <section className="px-dia-panel" aria-label="本次对照来源">
                  <h4>本次对照来源</h4>
                  {comparison.sources.map((anchor, index) => {
                    const doc = [...documents, ...tabs].find((item) =>
                      item.resourceId === anchor.resourceId && item.revision === anchor.revision,
                    );
                    return (
                      <div key={index} style={{ overflowWrap: 'anywhere' }}>
                        <button type="button" className="px-cite-btn" onClick={() => void jumpToCitation(anchor)}>
                          <BookOpen size={12} />
                          <span>{doc?.title ?? anchor.resourceId} · 第 {anchor.page} 页</span>
                        </button>
                        {anchor.quote && <div>{anchor.quote}</div>}
                      </div>
                    );
                  })}
                </section>
              )}

              <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', lineHeight: 1.5 }}>
                {firstOpinion ? '摘录只作为待核材料，不代表你的立场。' : '小Z 的独立判断仅供参考，不自动改写你的原话。'}
              </div>
            </section>
          </div>

          {legacySections.some(([, lines]) => lines.length > 0) && (
            <details className="px-dia-panel">
              <summary>旧版分栏记录 · 分类和页码未经核对</summary>
              {legacySections.map(([label, lines]) => lines.length > 0 && (
                <div key={label}>
                  <h4>{label}</h4>
                  <ul>
                    {lines.map((line, index) => (
                      <li key={index}><MarkdownText source={line} inline /></li>
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
