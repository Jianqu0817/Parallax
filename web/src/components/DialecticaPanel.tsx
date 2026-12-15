import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  GitCompare,
  HelpCircle,
  Lock,
  Plus,
  Scale,
  Sparkles,
} from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { BrandSpinner } from './BrandSpinner.tsx';
import { MarkdownText } from './MarkdownText.tsx';

export function DialecticaPanel() {
  const items = useWorkbenchStore((s) => s.dialecticaItems);
  const activeId = useWorkbenchStore((s) => s.activeDialecticaId);
  const selectedAnchor = useWorkbenchStore((s) => s.selectedAnchor);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const readingBookmark = useWorkbenchStore((s) => s.readingBookmark);
  const source = useWorkbenchStore((s) => s.source);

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
  const [showRevisionForm, setShowRevisionForm] = useState(false);

  const active = items.find((item) => item.id === activeId) ?? items[0] ?? null;

  const handleCreateAndCompare = async (runNow: boolean) => {
    const text = newClaim.trim();
    if (!text) return;
    const id = createDialectica(text, selectedAnchor);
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
            保留你的原话，与独立判断并列对照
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
                命题 #{items.length - idx}：{item.originalClaim.slice(0, 16)}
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
            <section className="px-dia-card px-dia-card--mine" aria-label="我的判断">
              <div className="px-dia-card__header">
                <span>我的判断</span>
                <span className="px-dia-lock-tag">
                  <Lock size={11} style={{ verticalAlign: 'text-bottom', marginRight: 3 }} />
                  原话已锁定
                </span>
              </div>
              <div
                style={{ fontSize: 14.5, lineHeight: 1.7, fontWeight: 500 }}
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
                    认识演化记录 · Aufheben（原话仍完整保留）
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
                        <strong>修订 #{i + 1}：</strong>
                        {rev.text}
                      </div>
                      {rev.note && (
                        <div style={{ color: 'var(--color-ink-muted)', marginTop: 2 }}>
                          改判依据：{rev.note}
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
                  onClick={() => setShowRevisionForm((v) => !v)}
                >
                  记录认识修订
                </button>
                <button
                  type="button"
                  className="px-btn"
                  onClick={() => setDialecticaStatus(active.id, 'suspended')}
                >
                  {active.status === 'suspended' ? '已保留异议（暂存分歧）' : '保留异议 / 暂存分歧'}
                </button>
              </div>

              {showRevisionForm && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6 }}>
                  <input
                    className="px-custom-instr"
                    placeholder="修订后的陈述…"
                    value={revisionText}
                    onChange={(e) => setRevisionText(e.target.value)}
                  />
                  <input
                    className="px-custom-instr"
                    placeholder="改判依据或新反例"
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
                      setShowRevisionForm(false);
                    }}
                  >
                    保存修订（保留原命题）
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
                      : active.aiJudgment
                        ? '重新对照'
                        : '请求独立对照'}
                  </span>
                </button>
              </div>

              {active.status === 'comparing' ? (
                <BrandSpinner size={16} label="小Z 正在分析前提、反例与边界…" />
              ) : active.aiJudgment ? (
                <div className="px-msg-ai__body">
                  <MarkdownText source={active.aiJudgment} links="desktop" />
                </div>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--color-ink-muted)', lineHeight: 1.6 }}>
                  已保留你的原话。点击「请求独立对照」，小Z 将从前提假设、反例与可验证步骤给出对照意见。
                </div>
              )}

              <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', lineHeight: 1.5 }}>
                小Z 的独立判断仅供参考，不自动改写你的原话；你可以自由补充理由、保留异议，或随时改判与切换视角。
              </div>
            </section>
          </div>

          {(active.consensus.length > 0 ||
            active.disputedPremises.length > 0 ||
            active.supportingEvidence.length > 0 ||
            active.opposingEvidence.length > 0 ||
            active.verificationQuestions.length > 0) && (
            <div className="px-dia-grid">
              {active.consensus.length > 0 && (
                <div className="px-dia-panel">
                  <h4>
                    <CheckCircle2
                      size={13}
                      style={{ verticalAlign: 'text-bottom', marginRight: 5, color: 'var(--color-success)' }}
                    />
                    双方共识
                  </h4>
                  <ul>
                    {active.consensus.map((item, idx) => (
                      <li key={idx}>
                        <MarkdownText source={item} inline />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {active.disputedPremises.length > 0 && (
                <div className="px-dia-panel">
                  <h4>
                    <Scale
                      size={13}
                      style={{ verticalAlign: 'text-bottom', marginRight: 5, color: 'var(--color-warning)' }}
                    />
                    分歧所在
                  </h4>
                  <ul>
                    {active.disputedPremises.map((item, idx) => (
                      <li key={idx}>
                        <MarkdownText source={item} inline />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(active.supportingEvidence.length > 0 || active.opposingEvidence.length > 0) && (
                <div className="px-dia-panel">
                  <h4>证据对照</h4>
                  <ul>
                    {active.supportingEvidence.map((ev, idx) => (
                      <li key={`sup-${idx}`}>
                        <strong>支持：</strong>
                        <MarkdownText source={ev.text} inline />
                        {ev.anchor && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="px-cite-btn"
                              style={{ padding: '1px 7px', fontSize: 11 }}
                              onClick={() => void jumpToCitation(ev.anchor!)}
                            >
                              第 {ev.anchor.page} 页
                            </button>
                          </>
                        )}
                      </li>
                    ))}
                    {active.opposingEvidence.map((ev, idx) => (
                      <li key={`opp-${idx}`}>
                        <strong>反例/边界：</strong>
                        <MarkdownText source={ev.text} inline />
                        {ev.anchor && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="px-cite-btn"
                              style={{ padding: '1px 7px', fontSize: 11 }}
                              onClick={() => void jumpToCitation(ev.anchor!)}
                            >
                              第 {ev.anchor.page} 页
                            </button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {active.verificationQuestions.length > 0 && (
                <div className="px-dia-panel">
                  <h4>
                    <HelpCircle
                      size={13}
                      style={{
                        verticalAlign: 'text-bottom',
                        marginRight: 5,
                        color: 'var(--color-accent-ink)',
                      }}
                    />
                    可验证的下一步
                  </h4>
                  <ul>
                    {active.verificationQuestions.map((q, idx) => (
                      <li key={idx}>
                        <MarkdownText source={q} inline />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
