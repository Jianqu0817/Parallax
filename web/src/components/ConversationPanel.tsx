import { ABILITY_LABEL, EVIDENCE_STATUS_LABEL } from './assessmentLabels.ts';
import { useEffect, useRef, useState } from 'react';
import type { Ability } from '../../../contracts/v03.ts';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Presentation,
  RefreshCw,
  Scale,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { BrandSpinner } from './BrandSpinner.tsx';
import { MarkdownText } from './MarkdownText.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';

const STATUS_LABEL: Record<string, string> = {
  streaming: '思考中',
  awaiting_approval: '等待授权',
  completed: '已完成',
  cancelled: '已中断',
  failed: '未能完成',
};

const ACTION_LABEL: Record<string, string> = {
  ask: '提问',
  compare: '辨析',
  delegate: '交给小Z',
};

const ASSESSMENT_GOAL_PRESETS = [
  '解释核心概念与测量口径',
  '推导边界条件与反例',
  '比较不同方案与适用条件',
];

export function ConversationPanel() {
  const host = useWorkbenchStore((s) => s.host);
  const conversationId = useWorkbenchStore((s) => s.conversationId);
  const turns = useWorkbenchStore((s) => s.turns);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const source = useWorkbenchStore((s) => s.source);
  const routeSnapshot = useWorkbenchStore((s) => s.routeSnapshot);
  const assessmentsByTurn = useWorkbenchStore((s) => s.assessmentsByTurn);
  const assessmentEditorTurnId = useWorkbenchStore((s) => s.assessmentEditorTurnId);

  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const decideApproval = useWorkbenchStore((s) => s.decideApproval);
  const createDialectica = useWorkbenchStore((s) => s.createDialectica);
  const runDialecticaCompare = useWorkbenchStore((s) => s.runDialecticaCompare);
  const openAssessmentEditor = useWorkbenchStore((s) => s.openAssessmentEditor);
  const requestAssessment = useWorkbenchStore((s) => s.requestAssessment);

  const [goalDraft, setGoalDraft] = useState('');
  const [taskDraft, setTaskDraft] = useState('');
  const [hintsDraft, setHintsDraft] = useState('');
  const [abilityDraft, setAbilityDraft] = useState<Ability>('explain');

  const endRef = useRef<HTMLDivElement>(null);
  const hideAvatar = displayMode === 'research';
  const canAssess = typeof host.assess === 'function';

  const beginAssessForTurn = (turnId: string) => {
    const existing = assessmentsByTurn[turnId];
    setGoalDraft(
      existing?.request.goal ??
        (source ? `核对《${source.title}》核心概念与测量口径` : '解释核心原理与适用条件'),
    );
    setTaskDraft(existing?.request.task ?? '');
    setHintsDraft(existing?.request.hints ?? '');
    setAbilityDraft(existing?.request.ability ?? 'explain');
    openAssessmentEditor(assessmentEditorTurnId === turnId ? null : turnId);
  };

  useEffect(() => {
    if (turns.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns.length, turns[turns.length - 1]?.text.length, turns[turns.length - 1]?.status]);

  if (turns.length === 0) {
    if (!source) {
      // Centered clean New Conversation Home header (Composer sits immediately below)
      return (
        <div className="px-home-stage__brand">
          <img
            src="./brand/B-signature.svg"
            alt="Parallax · 视差"
            className="px-home-stage__mark"
          />
          <p className="px-home-stage__lead">
            无需先建课。直接写下问题、展开辨析，或打开手头的资料开始阅读。
          </p>
        </div>
      );
    }

    return (
      <div className="px-chat-scroll">
        <div className="px-empty-state">
          <div className="px-empty-state__head">
            {!hideAvatar && (
              <div className="px-empty-state__avatar">
                <XiaoZAvatar framing="avatar" emotion="neutral" />
              </div>
            )}
            <div>
              <h2>正在安静阅读《{source.title}》</h2>
              <p>
                翻页与浏览不会触发打扰。划选左侧段落即可提问、辨析或摘记，也可以直接在下方写下你的判断。
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-chat-scroll">
      {turns.map((item) => {
        const { turn, status, text, sources, boardIds, approvals, endReason, error } = item;
        const compacting = item.compacting && activeTurnId === turn.turnId;
        const assessment = assessmentsByTurn[turn.turnId];
        const isEditingAssess = assessmentEditorTurnId === turn.turnId;
        const turnReadyForAssess = status !== 'streaming' && status !== 'awaiting_approval';
        return (
          <div key={turn.turnId} className="px-turn">
            <div className="px-msg-user">
              {turn.selection && (
                <div className="px-msg-user__quote">
                  第 {turn.selection.page} 页：「{turn.selection.quote}」
                </div>
              )}
              <div>{turn.text}</div>
              <div className="px-msg-user__foot">
                <span>{ACTION_LABEL[turn.action] ?? '提问'}</span>
                {canAssess && (
                  <button
                    type="button"
                    className="px-cite-btn"
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    disabled={!turnReadyForAssess || assessment?.status === 'loading'}
                    title={turnReadyForAssess ? '对这条作答进行独立评估' : '等待当前回复结束后可评估'}
                    onClick={() => beginAssessForTurn(turn.turnId)}
                  >
                    <ClipboardCheck size={11} />
                    <span>
                      {assessment?.status === 'loading'
                        ? '评估中…'
                        : assessment?.status === 'completed'
                          ? '重新评估'
                          : '正式评估'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="px-cite-btn"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => {
                    const id = createDialectica(turn.text, turn.selection);
                    void runDialecticaCompare(id);
                  }}
                >
                  <Scale size={11} />
                  <span>以此句进入辨析</span>
                </button>
              </div>
            </div>

            {isEditingAssess && (
              <form
                className="px-assess-form"
                aria-label="发起正式评估"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!goalDraft.trim()) return;
                  void requestAssessment({
                    conversationId,
                    turnId: turn.turnId,
                    goal: goalDraft.trim(),
                    ability: abilityDraft,
                    ...(taskDraft.trim() ? { task: taskDraft.trim() } : {}),
                    ...(hintsDraft.trim() ? { hints: hintsDraft.trim() } : {}),
                  });
                }}
              >
                <div className="px-assess-form__head">
                  <strong>
                    <ClipboardCheck size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
                    独立评估
                  </strong>
                  <span>结合本题相关提示，核对这次作答中你自己补充的推理。</span>
                </div>

                <div className="px-assess-presets">
                  {ASSESSMENT_GOAL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="px-btn"
                      style={{ minHeight: 24, padding: '0 8px', fontSize: 11.5 }}
                      onClick={() => setGoalDraft(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="px-assess-row">
                  <label className="px-assess-field">
                    <span>评估目标（必填）</span>
                    <input
                      type="text"
                      className="px-custom-instr"
                      aria-label="评估目标"
                      placeholder="例如：核对表 3 服务时间与排队延迟的测量口径"
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                    />
                  </label>
                  <label className="px-assess-field">
                    <span>考察能力</span>
                    <select
                      aria-label="能力维度"
                      className="px-select"
                      value={abilityDraft}
                      onChange={(e) => setAbilityDraft(e.target.value as Ability)}
                    >
                      <option value="explain">概念解释</option>
                      <option value="derive">推理演算</option>
                      <option value="compare">对比辨析</option>
                      <option value="implement">实践验证</option>
                      <option value="critique">批判改进</option>
                    </select>
                  </label>
                </div>

                <div className="px-assess-row">
                  <label className="px-assess-field">
                    <span>题目或材料背景（选填）</span>
                    <input
                      type="text"
                      className="px-custom-instr"
                      aria-label="任务背景"
                      placeholder="例如：论文第 3 页表 3 指标对齐"
                      value={taskDraft}
                      onChange={(e) => setTaskDraft(e.target.value)}
                    />
                  </label>
                  <label className="px-assess-field">
                    <span>补充说明（选填，无需手填老师已给提示）</span>
                    <input
                      type="text"
                      className="px-custom-instr"
                      aria-label="补充说明"
                      placeholder="例如：本次独立作答未看提示（可留空）"
                      value={hintsDraft}
                      onChange={(e) => setHintsDraft(e.target.value)}
                    />
                  </label>
                </div>

                <div className="px-assess-form__actions">
                  <button
                    type="submit"
                    className="px-btn px-btn--primary"
                    disabled={!goalDraft.trim() || assessment?.status === 'loading'}
                  >
                    <ClipboardCheck size={13} />
                    <span>开始独立评估</span>
                  </button>
                  <button
                    type="button"
                    className="px-btn"
                    onClick={() => openAssessmentEditor(null)}
                  >
                    取消
                  </button>
                </div>
              </form>
            )}

            <div className="px-msg-ai" data-turn-status={status}>
              <div className="px-msg-ai__head">
                <div className="px-msg-ai__who">
                  {!hideAvatar && (
                    <div className="px-msg-ai__avatar">
                      <XiaoZAvatar
                        framing="avatar"
                        emotion={
                          status === 'failed' || status === 'cancelled'
                            ? 'empathetic'
                            : status === 'awaiting_approval'
                              ? 'focused'
                              : 'explaining'
                        }
                      />
                    </div>
                  )}
                  <span>{hideAvatar ? '研究助手' : '小Z'}</span>
                </div>

                <span className="px-status-chip" data-status={status}>
                  {status === 'completed' && <CheckCircle2 size={12} />}
                  {status === 'awaiting_approval' && <ShieldAlert size={12} />}
                  {status === 'cancelled' && <XCircle size={12} />}
                  {status === 'failed' && <AlertCircle size={12} />}
                  <span>{compacting ? '整理中' : STATUS_LABEL[status] ?? status}</span>
                </span>
              </div>

              {text ? (
                <div className="px-msg-ai__body">
                  <MarkdownText source={text} links="desktop" />
                </div>
              ) : status === 'streaming' && !compacting ? (
                <BrandSpinner size={16} label="小Z 正在梳理…" />
              ) : status === 'completed' ? (
                <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
                  本轮已完成，但未产生正文输出（可查看执行步骤或重新提问）。
                </div>
              ) : null}

              {compacting && <BrandSpinner size={16} label="正在整理前文，原对话仍可回看" />}

              {approvals.map((app) => (
                <div key={app.requestId} className="px-approval-card" role="region" aria-label="授权确认">
                  <div>
                    <strong>需要你的确认：</strong>
                    {app.operation}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--color-ink-soft)' }}>
                    涉及对象：<code>{app.target}</code>
                  </div>
                  <div className="px-approval-card__actions">
                    {app.status === 'pending' ? (
                      status === 'completed' || status === 'cancelled' || status === 'failed' ? (
                        <span style={{ color: 'var(--color-ink-muted)', fontWeight: 500 }}>
                          本轮已结束，确认已关闭
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="px-btn px-btn--primary"
                            onClick={() => void decideApproval(turn.turnId, app.requestId, true)}
                          >
                            允许本次操作
                          </button>
                          <button
                            type="button"
                            className="px-btn px-btn--danger"
                            onClick={() => void decideApproval(turn.turnId, app.requestId, false)}
                          >
                            拒绝
                          </button>
                        </>
                      )
                    ) : app.status === 'deciding' ? (
                      <BrandSpinner size={14} label="正在提交你的决定…" />
                    ) : app.status === 'allowed' ? (
                      <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>已允许本次操作</span>
                    ) : app.status === 'denied' ? (
                      <span style={{ color: 'var(--color-danger)', fontWeight: 600 }}>
                        已拒绝该操作（仅影响本次操作执行，不影响讨论、观点表达与能力评估）
                      </span>
                    ) : (
                      <span style={{ color: 'var(--color-danger)', fontWeight: 600 }}>
                        操作确认回执异常（并非对你思考或作答的评价）：{app.error}
                      </span>
                    )}
                  </div>
                </div>
              ))}

              {(sources.length > 0 || boardIds.length > 0) && (
                <div className="px-msg-chips">
                  {sources.map((anchor, idx) => (
                    <button
                      key={`${anchor.resourceId}-${anchor.page}-${idx}`}
                      type="button"
                      className="px-cite-btn"
                      onClick={() => void jumpToCitation(anchor)}
                    >
                      <BookOpen size={12} />
                      <span>回到原文 · 第 {anchor.page} 页</span>
                    </button>
                  ))}
                  {boardIds.map((blockId) => (
                    <button
                      key={blockId}
                      type="button"
                      className="px-cite-btn"
                      onClick={() => setWorkspaceTab('board')}
                    >
                      <Presentation size={12} />
                      <span>查看白板</span>
                    </button>
                  ))}
                </div>
              )}

              {(status === 'cancelled' || status === 'failed') && (
                <div
                  style={{
                    fontSize: 12,
                    color: status === 'failed' ? 'var(--color-danger)' : 'var(--color-ink-muted)',
                  }}
                >
                  {error ||
                    endReason ||
                    (status === 'cancelled' ? '生成已由你中止，已保留现有输出。' : '本次回复未能完成。')}
                </div>
              )}
            </div>

            {assessment && (() => {
              const ability = assessment.request.ability ?? 'explain';
              const linkedEvidence = assessment.judgment ?? routeSnapshot?.evidence.find(
                ev => ev.turnId === turn.turnId && ev.ability === ability,
              );
              const verificationFailed = assessment.status === 'completed' && linkedEvidence?.verification === 'failed';
              const pending = verificationFailed || assessment.status === 'failed';
              const statusLabel = pending ? '评估待核' : linkedEvidence ? EVIDENCE_STATUS_LABEL[linkedEvidence.status] : '已完成';
              return (
                <section
                  className="px-assess-report"
                  data-assess-status={pending ? 'pending' : assessment.status}
                  aria-label="独立评估报告"
                >
                  <div className="px-assess-report__head">
                    <div className="px-assess-report__title">
                      <ClipboardCheck size={14} style={{ color: 'var(--color-accent-ink)' }} />
                      <strong>独立评估报告 · {ABILITY_LABEL[ability]}</strong>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className="px-status-chip"
                        data-status={assessment.status === 'loading' ? 'streaming' : pending ? 'cancelled' : 'completed'}
                      >
                        {assessment.status === 'loading' ? '评估中…' : statusLabel}
                      </span>
                      {assessment.status !== 'loading' && (
                        <button
                          type="button"
                          className="px-btn"
                          style={{ minHeight: 24, padding: '0 8px', fontSize: 11.5 }}
                          onClick={() => beginAssessForTurn(turn.turnId)}
                        >
                          <RefreshCw size={11} />
                          <span>修改目标</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="px-assess-meta">
                    <span>目标：{assessment.request.goal}</span>
                    {assessment.request.task && <span>背景：{assessment.request.task}</span>}
                    {assessment.request.hints && <span>线索：{assessment.request.hints}</span>}
                  </div>

                  {verificationFailed && (
                    <div
                      data-verification="failed"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--color-border-strong)',
                        background: 'var(--desk-paper)',
                        fontSize: 12.5,
                        color: 'var(--color-ink-soft)',
                      }}
                    >
                      <span style={{ flex: '1 1 220px', lineHeight: 1.55 }}>
                        {linkedEvidence?.reason} 已保留原答，这不代表你没有掌握。
                      </span>
                      <button
                        type="button"
                        className="px-btn"
                        onClick={() => {
                          setGoalDraft(
                            assessment.request.goal ??
                              (source
                                ? `核对《${source.title}》核心概念与测量口径`
                                : '解释核心原理与适用条件'),
                          );
                          setTaskDraft(assessment.request.task ?? '');
                          setHintsDraft(assessment.request.hints ?? '');
                          setAbilityDraft(assessment.request.ability ?? 'explain');
                          openAssessmentEditor(turn.turnId);
                        }}
                      >
                        <RefreshCw size={12} />
                        <span>重新评估</span>
                      </button>
                    </div>
                  )}

                  {assessment.status === 'loading' && (
                    <BrandSpinner size={15} label="正在干净评估上下文中核对作答与依据…" />
                  )}

                  {assessment.status === 'completed' && !verificationFailed && assessment.report && (
                    <>
                      <div className="px-msg-ai__body">
                        {assessment.judgment ? (
                          <>
                            <div>{assessment.judgment.reason}</div>
                            {assessment.judgment.quote && <div>依据原话：「{assessment.judgment.quote}」</div>}
                          </>
                        ) : <MarkdownText source={assessment.report} links="desktop" />}
                      </div>
                      <div className="px-assess-report__foot">
                        独立评估仅核对本条公开作答，不自动改动你的正式掌握状态。
                      </div>
                    </>
                  )}

                  {assessment.status === 'failed' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 13, color: 'var(--color-danger)' }}>
                        {assessment.error || '独立评估未能完成。'}
                      </div>
                      <div>
                        <button
                          type="button"
                          className="px-btn"
                          onClick={() => void requestAssessment(assessment.request)}
                        >
                          <RefreshCw size={12} />
                          <span>重试评估</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              );
            })()}
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
