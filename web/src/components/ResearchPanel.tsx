import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  BookmarkPlus,
  Check,
  Copy,
  Filter,
  FlaskConical,
  History,
  Link2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Square,
  Target,
} from 'lucide-react';
import type { ResearchRequest, ResearchTask } from '../../../contracts/v04.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

const TASK_STATUS_LABEL: Record<ResearchTask['status'], string> = {
  running: '后台运行中',
  waiting: '等待确认',
  paused: '已暂停',
  completed: '已完成',
  cancelled: '已取消',
  failed: '未能完成',
};

export function ResearchPanel() {
  const host = useWorkbenchStore((s) => s.host);
  const conversationId = useWorkbenchStore((s) => s.conversationId);
  const researchSnapshot = useWorkbenchStore((s) => s.researchSnapshot);
  const researchLoading = useWorkbenchStore((s) => s.researchLoading);
  const researchError = useWorkbenchStore((s) => s.researchError);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const selectedCompareSources = useWorkbenchStore((s) => s.selectedCompareSources);
  const backgroundExitPolicy = useWorkbenchStore((s) => s.backgroundExitPolicy);
  const memorySnapshot = useWorkbenchStore((s) => s.memorySnapshot);
  const memoryLoading = useWorkbenchStore((s) => s.memoryLoading);

  const refreshResearch = useWorkbenchStore((s) => s.refreshResearch);
  const saveResearchQuestion = useWorkbenchStore((s) => s.saveResearchQuestion);
  const startResearchTask = useWorkbenchStore((s) => s.startResearchTask);
  const controlResearchTask = useWorkbenchStore((s) => s.controlResearchTask);
  const setBackgroundExitPolicy = useWorkbenchStore((s) => s.setBackgroundExitPolicy);
  const toggleCompareSource = useWorkbenchStore((s) => s.toggleCompareSource);
  const dispatchMemoryAction = useWorkbenchStore((s) => s.dispatchMemoryAction);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);

  const [newQuestionText, setNewQuestionText] = useState('');
  const [pastedQuestionId, setPastedQuestionId] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedQuestionId, setSelectedQuestionId] = useState('');
  const [scopeInput, setScopeInput] = useState('');
  const [publicQuery, setPublicQuery] = useState('');
  const [experimentMode, setExperimentMode] = useState<'none' | 'rank-always' | 'rank-sometimes'>('none');
  const [enableReview, setEnableReview] = useState(true);
  const [narrowingTaskId, setNarrowingTaskId] = useState<string | null>(null);
  const [narrowScopeDraft, setNarrowScopeDraft] = useState('');

  const questions = researchSnapshot?.questions ?? [];
  const tasks = researchSnapshot?.tasks ?? [];
  const hasRunning = tasks.some((t) => t.status === 'running');

  useEffect(() => {
    if (host.research && !researchSnapshot && !researchLoading && !researchError) {
      void refreshResearch();
    }
  }, [host, researchSnapshot, researchLoading, researchError, refreshResearch]);

  useEffect(() => {
    if (questions.length > 0 && !questions.some((q) => q.id === selectedQuestionId)) {
      setSelectedQuestionId(questions[0].id);
    }
  }, [questions, selectedQuestionId]);

  useEffect(() => {
    if (!hasRunning || !host.research) return;
    const timer = setInterval(() => {
      void refreshResearch();
    }, 1500);
    return () => clearInterval(timer);
  }, [hasRunning, host, refreshResearch]);

  const copyQuestionId = (id: string) => {
    void navigator.clipboard?.writeText(id).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const docTitleFor = (resourceId: string) =>
    libraryDocs.find((d) => d.resourceId === resourceId)?.title ?? resourceId;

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
          <FlaskConical size={16} style={{ color: 'var(--color-accent-ink)' }} />
          <strong style={{ fontSize: 15 }}>问题与受托研究 · Objet a</strong>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {host.setExitPolicy && (
            <select
              aria-label="窗口关闭时后台任务策略"
              className="px-select"
              value={backgroundExitPolicy}
              onChange={(e) =>
                void setBackgroundExitPolicy(e.target.value as typeof backgroundExitPolicy)
              }
            >
              <option value="ask">关闭窗口时每次询问（任务运行中）</option>
              <option value="pause_on_exit">关闭窗口时暂停并保存进度</option>
              <option value="continue">关闭窗口后继续后台运行</option>
            </select>
          )}
          {host.research && (
            <button
              type="button"
              className="px-btn"
              disabled={researchLoading}
              onClick={() => void refreshResearch()}
            >
              <RefreshCw size={13} />
              <span>刷新状态</span>
            </button>
          )}
        </div>
      </div>

      {researchError && (
        <div className="px-error-box" style={{ margin: 0 }} role="alert">
          <strong>研究提示</strong>
          <span>{researchError}</span>
        </div>
      )}

      {/* Long-term independent questions */}
      <section className="px-dia-card" aria-label="独立研究问题">
        <div className="px-dia-card__header">
          <span>
            <Target size={13} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
            长期研究问题（独立保存，可跨对话继续追踪）
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
              共 {questions.length} 个
            </span>
            {host.saveQuestion && (
              <button
                type="button"
                className="px-btn"
                style={{ minHeight: 24, padding: '0 8px' }}
                onClick={() => setShowLinkInput((v) => !v)}
              >
                <Link2 size={11} />
                <span>{showLinkInput ? '收起关联' : '粘贴关联'}</span>
              </button>
            )}
          </div>
        </div>

        {host.saveQuestion && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="px-custom-instr"
              style={{ flex: '1 1 220px' }}
              aria-label="新建独立研究问题"
              placeholder="记下你的原命题或待验证的问题（保留原话）…"
              value={newQuestionText}
              onChange={(e) => setNewQuestionText(e.target.value)}
            />
            {showLinkInput && (
              <input
                type="text"
                className="px-custom-instr"
                style={{ flex: '0 1 180px' }}
                aria-label="粘贴已有问题标识"
                placeholder="粘贴问题标识…"
                value={pastedQuestionId}
                onChange={(e) => setPastedQuestionId(e.target.value)}
              />
            )}
            <button
              type="button"
              className="px-btn px-btn--primary"
              disabled={(!newQuestionText.trim() && !pastedQuestionId.trim()) || researchLoading}
              onClick={() => {
                const qId = pastedQuestionId.trim() || undefined;
                void saveResearchQuestion(newQuestionText.trim(), qId).then((q) => {
                  if (q) setSelectedQuestionId(q.id);
                });
                setNewQuestionText('');
                setPastedQuestionId('');
                setShowLinkInput(false);
              }}
            >
              <Plus size={13} />
              <span>{pastedQuestionId.trim() ? '关联已有问题' : '立为独立问题'}</span>
            </button>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {questions.map((q) => {
            const linkedHere = q.conversationIds.includes(conversationId);
            const savedQuestion = !!memorySnapshot?.items.some(
              (m) =>
                m.kind === 'idea' &&
                m.questionId === q.id &&
                m.text === q.original &&
                m.status !== 'withdrawn',
            );
            return (
              <div
                key={q.id}
                className="px-lib-item"
                style={{
                  borderColor: selectedQuestionId === q.id ? 'var(--color-accent-ink)' : undefined,
                }}
              >
                <div className="px-lib-item__head">
                  <strong style={{ fontSize: 13.5 }} data-testid={`question-text-${q.id}`}>
                    {q.original}
                  </strong>
                  <span className="px-chip">已关联 {q.conversationIds.length} 次对话</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className={`px-btn ${selectedQuestionId === q.id ? 'px-btn--primary' : ''}`}
                    onClick={() => setSelectedQuestionId(q.id)}
                  >
                    {selectedQuestionId === q.id ? '当前目标' : '设为研究目标'}
                  </button>
                  {!linkedHere && host.saveQuestion && (
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => void saveResearchQuestion(q.original, q.id)}
                    >
                      <Link2 size={12} />
                      <span>关联到本对话</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="px-btn"
                    title="复制问题标识以在其他对话关联"
                    onClick={() => copyQuestionId(q.id)}
                  >
                    <Copy size={12} />
                    <span>{copiedId === q.id ? '已复制标识' : '复制问题标识'}</span>
                  </button>
                  {host.updateMemory && (
                    <button
                      type="button"
                      className="px-btn"
                      disabled={memoryLoading || savedQuestion}
                      onClick={() =>
                        void dispatchMemoryAction({
                          type: 'save',
                          item: {
                            kind: 'idea',
                            text: q.original,
                            questionId: q.id,
                          },
                        })
                      }
                    >
                      <BookmarkPlus size={12} />
                      <span>{savedQuestion ? '已记入记忆中心' : '保存到记忆中心'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Start Delegated Background Research Task */}
      {host.startResearch && (
        <form
          className="px-dia-compose"
          aria-label="发起受托研究任务"
          onSubmit={(e) => {
            e.preventDefault();
            const targetId = selectedQuestionId || questions[0]?.id;
            if (!targetId) return;
            const req: ResearchRequest = {
              questionId: targetId,
              scope: scopeInput.trim() || '仅核对当前授权资料',
              sources: selectedCompareSources,
              ...(publicQuery.trim() ? { publicQuery: publicQuery.trim() } : {}),
              ...(experimentMode !== 'none' ? { experiment: experimentMode } : {}),
              review: enableReview,
            };
            void startResearchTask(req);
          }}
        >
          <strong style={{ fontSize: 13 }}>委托后台研究与对照验证（不阻塞当前讨论）</strong>

          <div className="px-assess-row">
            <label className="px-assess-field">
              <span>研究边界与限定条件</span>
              <input
                type="text"
                className="px-custom-instr"
                aria-label="研究边界"
                placeholder="例如：仅核对当前论文中的测量口径"
                value={scopeInput}
                onChange={(e) => setScopeInput(e.target.value)}
              />
            </label>
            <label className="px-assess-field">
              <span>公开文献检索关键词（选填）</span>
              <input
                type="text"
                className="px-custom-instr"
                aria-label="公开关键词"
                placeholder="留空则只查本地已授权资料"
                value={publicQuery}
                onChange={(e) => setPublicQuery(e.target.value)}
              />
            </label>
          </div>

          {libraryDocs.some((d) => d.stage !== 'failed') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
              <span style={{ color: 'var(--color-ink-muted)' }}>
                纳入核对资料（已选 {selectedCompareSources.length} 篇）：
              </span>
              {libraryDocs
                .filter((d) => d.stage !== 'failed')
                .map((doc) => {
                  const checked = selectedCompareSources.some(
                    (s) => s.resourceId === doc.resourceId && s.revision === doc.revision,
                  );
                  return (
                    <label
                      key={`${doc.resourceId}@${doc.revision}`}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          toggleCompareSource({ resourceId: doc.resourceId, revision: doc.revision })
                        }
                      />
                      <span>{doc.title}</span>
                    </label>
                  );
                })}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <select
              aria-label="验证实验方式"
              className="px-select"
              value={experimentMode}
              onChange={(e) => setExperimentMode(e.target.value as typeof experimentMode)}
            >
              <option value="none">仅资料核对与审查</option>
              <option value="rank-always">受控回放验证（排序不变对照）</option>
              <option value="rank-sometimes">受控回放验证（局部反转对照）</option>
            </select>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={enableReview}
                onChange={(e) => setEnableReview(e.target.checked)}
              />
              <span>附带独立核查</span>
            </label>

            <button
              type="submit"
              className="px-btn px-btn--primary"
              style={{ marginLeft: 'auto' }}
              disabled={researchLoading || (!selectedQuestionId && questions.length === 0)}
            >
              <Play size={13} />
              <span>启动后台研究</span>
            </button>
          </div>
        </form>
      )}

      {/* Delegated Task & Experiment Records */}
      {tasks.map((task, idx) => {
        const qTitle = questions.find((q) => q.id === task.questionId)?.original;
        const gaps = task.gaps ?? [];
        const completedWithGaps = task.status === 'completed' && gaps.length > 0;
        return (
          <section
            key={task.id}
            className="px-dia-card"
            data-task-status={task.status}
            aria-label={`研究任务 ${idx + 1}`}
          >
            <div className="px-dia-card__header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>研究任务 {idx + 1}</strong>
                {qTitle && <span className="px-chip">{qTitle.slice(0, 26)}</span>}
                <span
                  className="px-status-chip"
                  data-status={completedWithGaps ? 'with_gaps' : task.status}
                >
                  {completedWithGaps ? `执行结束 · ${gaps.length} 项缺口` : TASK_STATUS_LABEL[task.status]}
                </span>
              </div>

              {host.controlResearch && (
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {(task.status === 'running' || task.status === 'waiting') && (
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => void controlResearchTask(task.id, { type: 'pause' })}
                    >
                      <Pause size={12} />
                      <span>暂停</span>
                    </button>
                  )}
                  {task.status === 'paused' && (
                    <button
                      type="button"
                      className="px-btn px-btn--primary"
                      onClick={() => void controlResearchTask(task.id, { type: 'resume' })}
                    >
                      <Play size={12} />
                      <span>恢复</span>
                    </button>
                  )}
                  {(task.status === 'running' ||
                    task.status === 'waiting' ||
                    task.status === 'paused') && (
                    <>
                      <button
                        type="button"
                        className="px-btn"
                        onClick={() => {
                          setNarrowScopeDraft(task.scope);
                          setNarrowingTaskId(narrowingTaskId === task.id ? null : task.id);
                        }}
                      >
                        <Filter size={12} />
                        <span>收窄范围</span>
                      </button>
                      <button
                        type="button"
                        className="px-btn px-btn--danger"
                        onClick={() => void controlResearchTask(task.id, { type: 'cancel' })}
                      >
                        <Square size={12} />
                        <span>中止</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--color-ink-soft)' }}>
              <strong>当前阶段：</strong>
              {task.stage} · <strong>范围：</strong>
              {task.scope}
            </div>

            {gaps.length > 0 && (
              <div className="px-limit-box" role="status" style={{ overflowWrap: 'anywhere' }}>
                <AlertTriangle size={14} style={{ flex: 'none', marginTop: 2 }} />
                <div>
                  <strong>缺口与限制</strong>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                    {gaps.map((gap, i) => <li key={i}>{gap}</li>)}
                  </ul>
                </div>
              </div>
            )}

            {narrowingTaskId === task.id && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="px-custom-instr"
                  style={{ flex: '1 1 220px' }}
                  aria-label="收窄后范围"
                  value={narrowScopeDraft}
                  onChange={(e) => setNarrowScopeDraft(e.target.value)}
                />
                <button
                  type="button"
                  className="px-btn px-btn--primary"
                  onClick={() => {
                    void controlResearchTask(task.id, {
                      type: 'narrow',
                      scope: narrowScopeDraft,
                      sources: task.sources,
                      publicQuery: task.publicQuery,
                    });
                    setNarrowingTaskId(null);
                  }}
                >
                  应用新范围
                </button>
              </div>
            )}

            {task.status === 'waiting' && task.approval && (
              <div className="px-approval-card" role="region" aria-label="后台操作授权请求">
                <div>
                  <ShieldAlert size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
                  <strong>需要你确认：</strong>
                  {task.approval}
                </div>
                <div className="px-approval-card__actions">
                  <button
                    type="button"
                    className="px-btn px-btn--primary"
                    onClick={() => void controlResearchTask(task.id, { type: 'approve' })}
                  >
                    <Check size={13} />
                    <span>批准本次操作</span>
                  </button>
                  <button
                    type="button"
                    className="px-btn px-btn--danger"
                    onClick={() => void controlResearchTask(task.id, { type: 'deny' })}
                  >
                    <span>拒绝（保留已有证据）</span>
                  </button>
                </div>
              </div>
            )}

            {task.error && (
              <div className="px-limit-box">
                <AlertTriangle size={14} style={{ flex: 'none', marginTop: 2 }} />
                <span>{task.error}</span>
              </div>
            )}

            <div className="px-dia-grid">
              {task.plan && (
                <div className="px-dia-panel">
                  <h4>实验计划（尚非实测结果）</h4>
                  <div>{task.plan}</div>
                </div>
              )}

              {task.reviewText && (
                <div className="px-dia-panel">
                  <h4>独立核查</h4>
                  <div>{task.reviewText}</div>
                  {task.conflicts && task.conflicts.length > 0 && (
                    <div style={{ color: 'var(--color-warning)', fontSize: 12 }}>
                      发现分歧：{task.conflicts.join('；')}
                    </div>
                  )}
                </div>
              )}

              {task.observation && (
                <div className="px-dia-panel">
                  <h4>实际运行观察</h4>
                  <div>{task.observation}</div>
                  {task.inference && (
                    <div style={{ color: 'var(--color-accent-ink)', marginTop: 4 }}>
                      <strong>推断边界：</strong>
                      {task.inference}
                    </div>
                  )}
                  {task.status === 'completed' &&
                    host.updateMemory &&
                    (() => {
                      const savedObservation = !!memorySnapshot?.items.some(
                        (m) =>
                          m.kind === 'observation' &&
                          m.taskId === task.id &&
                          m.status !== 'withdrawn',
                      );
                      return (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                          <button
                            type="button"
                            className={`px-btn ${savedObservation ? '' : 'px-btn--primary'}`}
                            disabled={memoryLoading || savedObservation}
                            onClick={() =>
                              void dispatchMemoryAction({
                                type: 'save',
                                item: {
                                  kind: 'observation',
                                  text: task.observation!,
                                  taskId: task.id,
                                  questionId: task.questionId,
                                },
                              })
                            }
                          >
                            <BookmarkPlus size={12} />
                            <span>
                              {savedObservation ? '已保存到记忆中心' : '保存实验结果到记忆中心'}
                            </span>
                          </button>
                          {savedObservation && host.memory && (
                            <button
                              type="button"
                              className="px-btn"
                              onClick={() => setWorkspaceTab('memory')}
                            >
                              <History size={12} />
                              <span>前往记忆中心查看</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}
                </div>
              )}

              <div className="px-dia-panel">
                <h4>执行记录（{task.checkpoints.length}）</h4>
                <ul>
                  {task.checkpoints.map((cp, i) => (
                    <li key={i}>{cp.detail}</li>
                  ))}
                </ul>
              </div>
            </div>

            {task.evidence && task.evidence.evidence.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {task.evidence.evidence.map((ev, i) => (
                  <button
                    key={i}
                    type="button"
                    className="px-cite-btn"
                    onClick={() => void jumpToCitation(ev.anchor)}
                  >
                    <BookOpen size={12} />
                    <span>
                      {docTitleFor(ev.anchor.resourceId)} · 第 {ev.anchor.page} 页
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
