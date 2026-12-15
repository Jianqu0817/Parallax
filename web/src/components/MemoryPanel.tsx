import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Download,
  FileDiff,
  GitCommitHorizontal,
  History,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { MemoryItem, MemoryKind, MemoryRange } from '../../../contracts/v05.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

const KIND_LABEL: Record<MemoryKind, string> = {
  idea: '我的原话与猜想',
  preference: '学习偏好',
  opinion: '小Z 的判断',
  claim: '文献记录',
  observation: '实验观察',
  ability: '能力表现',
  task: '任务记录',
  episode: '学习历程',
};

const STATUS_LABEL: Record<MemoryItem['status'], string> = {
  current: '当前有效',
  superseded: '已有修订新版',
  contested: '存在反例',
  expired: '已过期',
  withdrawn: '已撤回',
  unsupported: '来源已撤销',
};

export function MemoryPanel() {
  const host = useWorkbenchStore((s) => s.host);
  const memorySnapshot = useWorkbenchStore((s) => s.memorySnapshot);
  const memoryQuery = useWorkbenchStore((s) => s.memoryQuery);
  const memoryLoading = useWorkbenchStore((s) => s.memoryLoading);
  const memoryError = useWorkbenchStore((s) => s.memoryError);
  const memoryNotice = useWorkbenchStore((s) => s.memoryNotice);
  const researchSnapshot = useWorkbenchStore((s) => s.researchSnapshot);
  const conversations = useWorkbenchStore((s) => s.conversations);
  const conversationId = useWorkbenchStore((s) => s.conversationId);

  const refreshMemory = useWorkbenchStore((s) => s.refreshMemory);
  const setMemoryQuery = useWorkbenchStore((s) => s.setMemoryQuery);
  const dispatchMemoryAction = useWorkbenchStore((s) => s.dispatchMemoryAction);
  const clearMemoryNotice = useWorkbenchStore((s) => s.clearMemoryNotice);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);

  const [kindFilter, setKindFilter] = useState<MemoryKind | 'all'>('all');
  const [newKind, setNewKind] = useState<'idea' | 'preference' | 'episode'>('idea');
  const [newQuestionId, setNewQuestionId] = useState('');
  const [newText, setNewText] = useState('');
  const [newConditions, setNewConditions] = useState('');
  const [revisingId, setRevisingId] = useState<string | null>(null);
  const [reviseText, setReviseText] = useState('');
  const [reviseConditions, setReviseConditions] = useState('');
  const [reviseReason, setReviseReason] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedConvIds, setSelectedConvIds] = useState<string[]>([conversationId]);
  const [exportPreview, setExportPreview] = useState<string | null>(null);

  useEffect(() => {
    if (host.memory && !memorySnapshot && !memoryLoading && !memoryError) {
      void refreshMemory();
    }
  }, [host, memorySnapshot, memoryLoading, memoryError, refreshMemory]);

  const allItems = memorySnapshot?.items ?? [];
  const items = allItems.filter((item) => kindFilter === 'all' || item.kind === kindFilter);
  const changes = memorySnapshot?.changes ?? [];
  const questions = researchSnapshot?.questions ?? [];
  const scope = useWorkbenchStore(s => s.scope);
  const spaces = useWorkbenchStore(s => s.spaces);
  const linked = scope.kind !== 'free' && spaces.find(space => space.id === scope.id)?.domainIds?.length;
  const currentLabel = scope.kind === 'free' ? '仅当前对话' : linked ? '本空间与关联领域' : '当前空间';
  const rangeMode = memorySnapshot?.range.mode ?? 'current';

  const setRange = (mode: MemoryRange['mode']) => {
    if (mode === 'selected') {
      const ids = selectedConvIds.length > 0 ? selectedConvIds : [conversationId];
      void dispatchMemoryAction({
        type: 'setRange',
        range: { mode: 'selected', conversationIds: ids },
      });
      return;
    }
    void dispatchMemoryAction({ type: 'setRange', range: { mode } });
  };

  const handleExportPreview = async () => {
    await dispatchMemoryAction({ type: 'export' });
    const lines = [
      `# 视差记忆导出`,
      '',
      ...items.map(
        (m) =>
          `- [${KIND_LABEL[m.kind]} · ${m.author} · ${STATUS_LABEL[m.status]}] ${m.text}${
            m.conditions ? `\n  - 适用条件：${m.conditions}` : ''
          }\n  - 原话/出处：${m.quote}`,
      ),
    ];
    setExportPreview(lines.join('\n'));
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
          <History size={16} style={{ color: 'var(--color-accent-ink)' }} />
          <strong style={{ fontSize: 15 }}>认识演化 · Aufheben</strong>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {host.updateMemory && (
            <>
              <button
                type="button"
                className="px-btn"
                disabled={memoryLoading}
                onClick={() => void dispatchMemoryAction({ type: 'rebuild' })}
              >
                <RefreshCw size={13} />
                <span>重建索引</span>
              </button>
              <button
                type="button"
                className="px-btn"
                disabled={memoryLoading}
                onClick={() => void handleExportPreview()}
              >
                <Download size={13} />
                <span>导出快照</span>
              </button>
              <button
                type="button"
                className="px-btn"
                disabled={memoryLoading}
                onClick={() => void dispatchMemoryAction({ type: 'import' })}
              >
                <Upload size={13} />
                <span>导入核对</span>
              </button>
            </>
          )}
        </div>
      </div>

      {memoryNotice && (
        <div className="px-return-bar" style={{ borderRadius: 6 }}>
          <span>{memoryNotice}</span>
          <button type="button" aria-label="关闭记忆提示" onClick={clearMemoryNotice}>
            <X size={14} />
          </button>
        </div>
      )}

      {memoryError && (
        <div className="px-error-box" style={{ margin: 0 }} role="alert">
          <strong>记忆中心提示</strong>
          <span>{memoryError}</span>
        </div>
      )}

      {/* Scope & Isolation Bar */}
      <section className="px-dia-card" aria-label="记忆检索范围与隔离控制">
        <div className="px-dia-card__header">
          <span>
            <Lock size={13} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
            可见范围与对话隔离
          </span>
          <span className="px-chip" data-testid="memory-range-badge">
            范围：
            {rangeMode === 'isolated'
              ? '完全隔离'
              : rangeMode === 'current'
                ? currentLabel
                : rangeMode === 'selected'
                  ? '指定对话'
                  : '已授权全局'}
          </span>
        </div>

        {host.updateMemory && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                { mode: 'isolated', label: '完全隔离' },
                { mode: 'current', label: currentLabel },
                { mode: 'selected', label: '指定对话' },
                { mode: 'global', label: '已授权全局' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.mode}
                type="button"
                className={`px-btn ${rangeMode === opt.mode ? 'px-btn--primary' : ''}`}
                disabled={memoryLoading}
                onClick={() => setRange(opt.mode)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {rangeMode === 'current' && (scope.kind === 'domain' || linked) ? (
          <div className="px-nav-item__meta" style={{ marginTop: 8 }}>
            {scope.kind === 'domain'
              ? '关联的课程和项目可以查阅本领域的有效记忆。仅自己使用时，请选「完全隔离」。'
              : '可查阅所关联领域的有效记忆。要更正或撤回，请回到原领域。'}
          </div>
        ) : null}
        {host.updateMemory && rangeMode === 'selected' && conversations.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
            {conversations.map((c) => {
              const checked = selectedConvIds.includes(c.conversationId);
              return (
                <label
                  key={c.conversationId}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = checked
                        ? selectedConvIds.filter((id) => id !== c.conversationId)
                        : [...selectedConvIds, c.conversationId];
                      setSelectedConvIds(next);
                      void dispatchMemoryAction({
                        type: 'setRange',
                        range: { mode: 'selected', conversationIds: next },
                      });
                    }}
                  />
                  <span>{c.title}</span>
                </label>
              );
            })}
          </div>
        )}

        <form
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            void refreshMemory();
          }}
        >
          <input
            type="text"
            className="px-custom-instr"
            style={{ flex: '1 1 200px' }}
            aria-label="检索历史判断与记忆"
            placeholder="检索曾经改判的理由、学习偏好或文献依据…"
            value={memoryQuery}
            onChange={(e) => setMemoryQuery(e.target.value)}
          />
          <button type="submit" className="px-btn px-btn--primary" disabled={memoryLoading}>
            <Search size={13} />
            <span>检索</span>
          </button>
        </form>
      </section>

      {/* External File Changes Diff */}
      {changes.length > 0 && (
        <section className="px-dia-card px-dia-card--ai" aria-label="外部文件修订差异">
          <div className="px-dia-card__header">
            <span>
              <FileDiff size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
              检测到外部文件有修改（需你核对后才会同步）
            </span>
          </div>
          {changes.map((diff) => (
            <div key={diff.id} className="px-lib-item" style={{ gap: 8 }}>
              <div className="px-dia-columns">
                <div className="px-dia-panel">
                  <h4>当前保留版本</h4>
                  <div>{diff.before}</div>
                </div>
                <div className="px-dia-panel">
                  <h4>外部修改版本</h4>
                  <div>{diff.after}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="px-btn px-btn--primary"
                  onClick={() => void dispatchMemoryAction({ type: 'acceptEdit', id: diff.id })}
                >
                  <Check size={13} />
                  <span>采纳外部修改</span>
                </button>
                <button
                  type="button"
                  className="px-btn"
                  onClick={() => void dispatchMemoryAction({ type: 'discardEdit', id: diff.id })}
                >
                  <span>保留当前版本</span>
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {exportPreview && (
        <section className="px-dia-card" aria-label="导出内容预览">
          <div className="px-dia-card__header">
            <span>手稿记忆导出预览</span>
            <button type="button" className="px-btn" onClick={() => setExportPreview(null)}>
              关闭预览
            </button>
          </div>
          <pre
            style={{
              margin: 0,
              padding: 10,
              borderRadius: 6,
              background: 'var(--desk-paper-subtle)',
              fontSize: 12,
              overflowX: 'auto',
            }}
          >
            {exportPreview}
          </pre>
        </section>
      )}

      {/* Quick Save Idea / Natural Preference */}
      {host.updateMemory && (
        <form
          className="px-dia-compose"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newText.trim()) return;
            void dispatchMemoryAction({
              type: 'save',
              item: {
                kind: newKind,
                text: newText.trim(),
                ...(newConditions.trim() ? { conditions: newConditions.trim() } : {}),
                ...(newKind === 'idea' && newQuestionId ? { questionId: newQuestionId } : {}),
                stable: newKind === 'preference',
              },
            });
            setNewText('');
            setNewConditions('');
            setNewQuestionId('');
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: 13 }}>记录我的原话判断或教学偏好</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {newKind === 'idea' && host.research && questions.length > 0 && (
                <select
                  aria-label="关联研究问题"
                  className="px-select"
                  value={newQuestionId}
                  onChange={(e) => setNewQuestionId(e.target.value)}
                >
                  <option value="">不关联特定研究问题</option>
                  {questions.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.original.slice(0, 22)}
                    </option>
                  ))}
                </select>
              )}
                <select
                aria-label="记忆条目类型"
                className="px-select"
                value={newKind}
                onChange={(e) => {
                  const val = e.target.value as 'idea' | 'preference' | 'episode';
                  setNewKind(val);
                  if (val !== 'idea') setNewQuestionId('');
                }}
              >
                <option value="idea">我的判断与猜想</option>
                <option value="preference">稳定教学偏好</option>
                <option value="episode">学习历程</option>
              </select>
            </div>
          </div>
          <input
            type="text"
            className="px-custom-instr"
            aria-label="新增判断或偏好内容"
            placeholder={
              newKind === 'preference'
                ? '例如：讲公式时先给直觉，再给严格推导'
                : newKind === 'episode'
                  ? '记录一次具体的学习经过或卡壳转折…'
                  : '写下你当前的判断或猜想…'
            }
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="px-custom-instr"
              style={{ flex: '1 1 200px' }}
              aria-label="适用边界条件"
              placeholder="成立条件或限制（选填）…"
              value={newConditions}
              onChange={(e) => setNewConditions(e.target.value)}
            />
            <button
              type="submit"
              className="px-btn px-btn--primary"
              disabled={!newText.trim() || memoryLoading}
            >
              <Plus size={13} />
              <span>记入记忆中心</span>
            </button>
          </div>
        </form>
      )}

      {/* Provenance Filter & Evolution Timeline */}
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`px-btn ${kindFilter === 'all' ? 'px-btn--primary' : ''}`}
          onClick={() => setKindFilter('all')}
        >
          全部 ({allItems.length})
        </button>
        {(['idea', 'opinion', 'claim', 'observation', 'episode', 'preference', 'ability'] as MemoryKind[]).map(
          (k) => (
            <button
              key={k}
              type="button"
              className={`px-btn ${kindFilter === k ? 'px-btn--primary' : ''}`}
              onClick={() => setKindFilter(k)}
            >
              {KIND_LABEL[k]}
            </button>
          ),
        )}
      </div>

      {items.length === 0 ? (
        <div className="px-dia-panel" style={{ padding: 16 }}>
          当前范围下没有匹配的记录。
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((item) => {
            const expanded = !!expandedIds[item.id];
            const isLong =
              item.text.length > 90 || !!item.conditions || !!item.supersedes || !!item.counters;
            const linkedQuestion = item.questionId
              ? questions.find((q) => q.id === item.questionId)?.original
              : undefined;
            const supersededTarget = item.supersedes
              ? allItems.find((m) => m.id === item.supersedes)
              : undefined;
            const counteredTarget = item.counters
              ? allItems.find((m) => m.id === item.counters)
              : undefined;

            return (
              <article
                key={item.id}
                className="px-dia-card"
                data-memory-id={item.id}
                data-memory-status={item.status}
              >
                <div className="px-dia-card__header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="px-chip">{KIND_LABEL[item.kind]}</span>
                    <span className="px-stage-pill">{item.author}</span>
                    {item.inherited && <span className="px-nav-item__meta">领域记忆 · 只读</span>}
                    {linkedQuestion && (
                      <span className="px-nav-item__meta">
                        问题：{linkedQuestion.slice(0, 18)}
                      </span>
                    )}
                    {item.supersedes && (
                      <span className="px-nav-item__meta">
                        <GitCommitHorizontal size={12} style={{ verticalAlign: 'text-bottom' }} />{' '}
                        修订自「{supersededTarget?.text.slice(0, 16) ?? '先前判断'}」
                      </span>
                    )}
                    {item.counters && (
                      <span className="px-nav-item__meta">
                        反驳「{counteredTarget?.text.slice(0, 16) ?? '原判断'}」
                      </span>
                    )}
                  </div>
                  <span
                    className="px-status-chip"
                    data-status={
                      item.status === 'current'
                        ? 'completed'
                        : item.status === 'superseded'
                          ? 'cancelled'
                          : 'failed'
                    }
                  >
                    {STATUS_LABEL[item.status]}
                  </span>
                </div>

                <div
                  style={{
                    fontSize: 14,
                    lineHeight: 1.65,
                    fontWeight: item.kind === 'idea' ? 600 : 400,
                  }}
                >
                  {item.text}
                </div>

                {item.conditions && (expanded || item.text.length <= 90) && (
                  <div style={{ fontSize: 12.5, color: 'var(--color-accent-ink)' }}>
                    <strong>成立条件：</strong>
                    {item.conditions}
                  </div>
                )}

                {item.revisionReason && (
                  <div style={{ fontSize: 12.5, color: 'var(--color-ink-soft)' }}>
                    <strong>改判理由：</strong>
                    {item.revisionReason}
                  </div>
                )}

                {expanded && (
                  <div className="px-msg-user__quote" style={{ margin: 0 }}>
                    原话记录：「{item.quote}」
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {isLong && (
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => setExpandedIds((prev) => ({ ...prev, [item.id]: !expanded }))}
                    >
                      {expanded ? '收起详情' : '查看原话与条件'}
                    </button>
                  )}

                  {item.anchor && (
                    <button
                      type="button"
                      className="px-cite-btn"
                      onClick={() => void jumpToCitation(item.anchor!)}
                    >
                      <BookOpen size={12} />
                      <span>回看第 {item.anchor.page} 页</span>
                    </button>
                  )}

                  {host.updateMemory && !item.inherited && item.status === 'current' && item.kind === 'idea' && (
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => {
                        setRevisingId(revisingId === item.id ? null : item.id);
                        setReviseText(item.text);
                        setReviseConditions(item.conditions ?? '');
                        setReviseReason('');
                      }}
                    >
                      <span>基于此条改判</span>
                    </button>
                  )}

                  {host.updateMemory && !item.inherited && item.kind === 'claim' && item.status !== 'unsupported' && (
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() =>
                        void dispatchMemoryAction({ type: 'revokeSource', sourceId: item.sourceId })
                      }
                    >
                      <ShieldOff size={12} />
                      <span>撤销来源支持</span>
                    </button>
                  )}

                  {host.updateMemory && !item.inherited && item.status !== 'withdrawn' && (
                    <button
                      type="button"
                      className="px-btn px-btn--danger"
                      onClick={() => void dispatchMemoryAction({ type: 'withdraw', id: item.id })}
                    >
                      <Trash2 size={12} />
                      <span>撤回</span>
                    </button>
                  )}
                </div>

                {revisingId === item.id && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      paddingTop: 6,
                      borderTop: '1px dashed var(--color-border-strong)',
                    }}
                  >
                    <input
                      type="text"
                      className="px-custom-instr"
                      aria-label="修订后判断"
                      value={reviseText}
                      onChange={(e) => setReviseText(e.target.value)}
                    />
                    <input
                      type="text"
                      className="px-custom-instr"
                      aria-label="旧判断仍成立的条件"
                      placeholder="旧说法在什么边界下仍成立（选填）…"
                      value={reviseConditions}
                      onChange={(e) => setReviseConditions(e.target.value)}
                    />
                    <input
                      type="text"
                      className="px-custom-instr"
                      aria-label="改判理由"
                      placeholder="为何作出本次修订 / 新发现的反例（选填）…"
                      value={reviseReason}
                      onChange={(e) => setReviseReason(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="px-btn px-btn--primary"
                        disabled={!reviseText.trim()}
                        onClick={() => {
                          void dispatchMemoryAction({
                            type: 'save',
                            item: {
                              kind: 'idea',
                              text: reviseText.trim(),
                              ...(reviseConditions.trim()
                                ? { conditions: reviseConditions.trim() }
                                : {}),
                              ...(reviseReason.trim()
                                ? { revisionReason: reviseReason.trim() }
                                : {}),
                              supersedes: item.id,
                              questionId: item.questionId,
                            },
                          });
                          setRevisingId(null);
                          setReviseReason('');
                        }}
                      >
                        保存修订（保留旧版）
                      </button>
                      <button
                        type="button"
                        className="px-btn"
                        onClick={() => setRevisingId(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
