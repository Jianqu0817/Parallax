import { ABILITY_LABEL, EVIDENCE_STATUS_LABEL } from './assessmentLabels.ts';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  GitBranch,
  GitMerge,
  Plus,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type { Ability, RouteNode } from '../../../contracts/v03.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

const NODE_STATUS_LABEL: Record<RouteNode['status'], string> = {
  ready: '待学',
  visiting: '当前进行',
  paused: '已暂停',
  skipped: '已跳过（未核验）',
  done: '已完成（待核验）',
};

export function RoadmapPanel() {
  const host = useWorkbenchStore((s) => s.host);
  const routeSnapshot = useWorkbenchStore((s) => s.routeSnapshot);
  const routeLoading = useWorkbenchStore((s) => s.routeLoading);
  const routeError = useWorkbenchStore((s) => s.routeError);
  const abilityFilter = useWorkbenchStore((s) => s.abilityFilter);
  const dueOnlyFilter = useWorkbenchStore((s) => s.dueOnlyFilter);
  const filteredAbilities = useWorkbenchStore((s) => s.filteredAbilities);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const boundSources = useWorkbenchStore((s) => s.boundSources);
  const source = useWorkbenchStore((s) => s.source);
  const currentPage = useWorkbenchStore((s) => s.currentPage);
  const turns = useWorkbenchStore((s) => s.turns);

  const refreshRoute = useWorkbenchStore((s) => s.refreshRoute);
  const dispatchRouteAction = useWorkbenchStore((s) => s.dispatchRouteAction);
  const branchToShortLesson = useWorkbenchStore((s) => s.branchToShortLesson);
  const refreshAbilities = useWorkbenchStore((s) => s.refreshAbilities);
  const requestAssessment = useWorkbenchStore((s) => s.requestAssessment);

  const [newNodeTitle, setNewNodeTitle] = useState('');
  const [branchTitle, setBranchTitle] = useState('');
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctReason, setCorrectReason] = useState('');

  useEffect(() => {
    if (host.route && !routeSnapshot && !routeLoading && !routeError) {
      void refreshRoute();
    }
  }, [host, routeSnapshot, routeLoading, routeError, refreshRoute]);

  const nodes = routeSnapshot?.nodes ?? [];
  const currentNode = nodes.find((n) => n.id === routeSnapshot?.current);
  const returnPoint = routeSnapshot?.returnPoint;

  const resolveDocTitle = (resourceId: string) =>
    libraryDocs.find((d) => d.resourceId === resourceId)?.title ??
    boundSources.find((d) => d.resourceId === resourceId)?.title ??
    '当前资料';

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
          <RouteIcon size={16} style={{ color: 'var(--color-accent-ink)' }} />
          <strong style={{ fontSize: 15 }}>学习路线与认知证据</strong>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {host.changeRoute && (
            <button
              type="button"
              className="px-btn"
              disabled={routeLoading}
              onClick={() => void dispatchRouteAction({ type: 'undo' })}
            >
              <RotateCcw size={13} />
              <span>撤销调整</span>
            </button>
          )}
        </div>
      </div>

      {routeError && (
        <div className="px-error-box" style={{ margin: 0 }} role="alert">
          <strong>路线操作提示</strong>
          <span>{routeError}</span>
        </div>
      )}

      {/* Active Branch Return Point Banner */}
      {returnPoint && (
        <div className="px-limit-box" role="region" aria-label="分支返回点">
          <GitBranch size={15} style={{ flex: 'none', marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <strong>当前处于临时短课：{currentNode?.title ?? '分支任务'}</strong>
            <div style={{ fontSize: 12, marginTop: 2 }}>
              已记住原位置：
              {returnPoint.page
                ? `《${resolveDocTitle(returnPoint.page.resourceId)}》第 ${returnPoint.page.page} 页`
                : '原对话处'}
              {returnPoint.draft ? ` · 未发送草稿「${returnPoint.draft.slice(0, 18)}…」` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="px-btn px-btn--primary"
              onClick={() => void dispatchRouteAction({ type: 'return' })}
            >
              <ArrowLeft size={13} />
              <span>返回原任务与位置</span>
            </button>
            <button
              type="button"
              className="px-btn"
              onClick={() => void dispatchRouteAction({ type: 'merge' })}
            >
              <GitMerge size={13} />
              <span>合并成果并返回</span>
            </button>
          </div>
        </div>
      )}

      {/* Route Reorganization Proposal */}
      {routeSnapshot?.proposal && (
        <section className="px-dia-card px-dia-card--ai" aria-label="路线调整建议">
          <div className="px-dia-card__header">
            <span>
              <Sparkles size={13} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
              路线调整建议（需你同意才会修改）
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="px-btn px-btn--primary"
                disabled={routeLoading}
                onClick={() => void dispatchRouteAction({ type: 'accept' })}
              >
                <Check size={13} />
                <span>批准加入路线</span>
              </button>
              <button
                type="button"
                className="px-btn"
                disabled={routeLoading}
                onClick={() => void dispatchRouteAction({ type: 'reject' })}
              >
                <X size={13} />
                <span>保留原主线</span>
              </button>
            </div>
          </div>
          <strong style={{ fontSize: 13.5 }}>{routeSnapshot.proposal.title}</strong>
          <div style={{ fontSize: 12.5, color: 'var(--color-ink-soft)' }}>
            {routeSnapshot.proposal.reason}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
            {routeSnapshot.proposal.steps.map((step, i) => (
              <span key={i} className="px-chip">
                {step}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Quick Branch Short Lesson & Add Node */}
      <div className="px-dia-compose">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="px-custom-instr"
            style={{ flex: '1 1 220px' }}
            aria-label="临时补课分支名称"
            placeholder="需要临时补一个前置概念？输入短课主题…"
            value={branchTitle}
            onChange={(e) => setBranchTitle(e.target.value)}
          />
          <button
            type="button"
            className="px-btn px-btn--primary"
            disabled={!host.changeRoute || routeLoading}
            onClick={() => {
              void branchToShortLesson(branchTitle || '前置概念短课');
              setBranchTitle('');
            }}
          >
            <GitBranch size={13} />
            <span>开临时短课（记住{source ? `第 ${currentPage} 页` : '当前'}位置）</span>
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="px-custom-instr"
            style={{ flex: '1 1 220px' }}
            aria-label="新增任务节点名称"
            placeholder="新增学习或验证节点…"
            value={newNodeTitle}
            onChange={(e) => setNewNodeTitle(e.target.value)}
          />
          <button
            type="button"
            className="px-btn"
            disabled={!newNodeTitle.trim() || !host.changeRoute || routeLoading}
            onClick={() => {
              void dispatchRouteAction({
                type: 'add',
                title: newNodeTitle,
                requires: routeSnapshot?.current ? [routeSnapshot.current] : [],
              });
              setNewNodeTitle('');
            }}
          >
            <Plus size={13} />
            <span>添加节点</span>
          </button>
        </div>
      </div>

      {/* Task Graph Nodes */}
      <section className="px-dia-card" aria-label="任务图节点">
        <div className="px-dia-card__header">
          <span>学习路线节点（跳过与完成均不等同于已掌握）</span>
          <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>共 {nodes.length} 项</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {nodes.map((node) => {
            const isCurrent = node.id === routeSnapshot?.current;
            const parentTitle = node.branchFrom
              ? nodes.find((n) => n.id === node.branchFrom)?.title
              : undefined;
            return (
              <div
                key={node.id}
                className="px-lib-item"
                style={{
                  borderColor: isCurrent ? 'var(--color-accent-ink)' : undefined,
                  background: isCurrent ? 'var(--color-accent-softer)' : undefined,
                }}
              >
                <div className="px-lib-item__head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <strong style={{ fontSize: 13.5 }}>{node.title}</strong>
                    {parentTitle && (
                      <span className="px-chip" style={{ fontSize: 11 }}>
                        分支自「{parentTitle}」
                      </span>
                    )}
                  </div>
                  <span className="px-stage-pill" data-route-status={node.status}>
                    {NODE_STATUS_LABEL[node.status]}
                  </span>
                </div>

                {node.requires.length > 0 && (
                  <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                    前置依赖：
                    {node.requires.map((id) => nodes.find((n) => n.id === id)?.title || id).join('、')}
                  </div>
                )}

                {host.changeRoute && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => void dispatchRouteAction({ type: 'visit', nodeId: node.id })}
                    >
                      进入学习
                    </button>
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => void dispatchRouteAction({ type: 'skip', nodeId: node.id })}
                    >
                      <SkipForward size={12} />
                      <span>先跳过</span>
                    </button>
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => void dispatchRouteAction({ type: 'complete', nodeId: node.id })}
                    >
                      <Check size={12} />
                      <span>标为完成</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Evidence-based Cognitive Cards */}
      <section className="px-dia-card" aria-label="证据式认知卡">
        <div className="px-dia-card__header">
          <span>认知档案（仅凭真实作答证据判定，不展示虚构百分比）</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label="筛选能力维度"
              className="px-select"
              value={abilityFilter}
              onChange={(e) =>
                void refreshAbilities(e.target.value as Ability | 'all', dueOnlyFilter)
              }
            >
              <option value="all">全部能力</option>
              {(Object.keys(ABILITY_LABEL) as Ability[]).map((ab) => (
                <option key={ab} value={ab}>
                  {ABILITY_LABEL[ab]}
                </option>
              ))}
            </select>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={dueOnlyFilter}
                onChange={(e) => void refreshAbilities(abilityFilter, e.target.checked)}
              />
              <span>仅看到期复习</span>
            </label>
          </div>
        </div>

        {filteredAbilities.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--color-ink-muted)' }}>
            当前筛选下尚无能力证据记录。对任意作答发起「正式评估」后会记录于此。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filteredAbilities.map((ev) => {
              const verificationFailed = ev.verification === 'failed';
              const originalTurnText = turns.find((t) => t.turn.turnId === ev.turnId)?.turn.text;
              const quoteText = ev.quote
                ? `依据原话：「${ev.quote}」`
                : verificationFailed
                  ? originalTurnText
                    ? `学生原答：「${originalTurnText}」`
                    : '原答已保留在对应对话记录中'
                  : `依据原话：「${ev.quote}」`;
              return (
                <article
                  key={ev.id}
                  className="px-lib-item"
                  data-evidence-status={ev.status}
                  data-verification={ev.verification}
                >
                  <div className="px-lib-item__head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="px-chip">{ABILITY_LABEL[ev.ability]}</span>
                      <strong style={{ fontSize: 13 }}>{ev.goal}</strong>
                    </div>
                    <span
                      className="px-status-chip"
                      data-status={
                        verificationFailed
                          ? 'cancelled'
                          : ev.status === 'supported'
                            ? 'completed'
                            : (ev.status === 'assisted' || ev.status === 'partial')
                              ? 'awaiting_approval'
                              : ev.status === 'withdrawn'
                                ? 'cancelled'
                                : 'failed'
                      }
                    >
                      {verificationFailed ? '评估待核' : EVIDENCE_STATUS_LABEL[ev.status]}
                    </span>
                  </div>

                  {verificationFailed && (
                    <div
                      style={{
                        fontSize: 12.5,
                        lineHeight: 1.55,
                        color: 'var(--color-ink-soft)',
                        background: 'var(--desk-paper-subtle)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '7px 10px',
                      }}
                    >
                      本次评估需要重新核对，这不代表你没有掌握；你的原答已完整保留，既有有效记录不会被覆盖。
                    </div>
                  )}

                  <div className="px-msg-user__quote" style={{ margin: 0 }}>
                    {quoteText}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--color-ink-soft)' }}>
                    评估说明：{ev.reason}
                    {ev.hints ? `（线索条件：${ev.hints}）` : ''}
                    {ev.due ? ` · 建议复习：${ev.due.slice(0, 10)}` : ''}
                  </div>

                  {((typeof host.assess === 'function' && verificationFailed) ||
                    (host.changeRoute && ev.status !== 'withdrawn')) && (
                    <div>
                      {correctingId === ev.id && host.changeRoute && ev.status !== 'withdrawn' ? (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          <input
                            type="text"
                            className="px-custom-instr"
                            style={{ flex: '1 1 200px' }}
                            aria-label="纠正认知说明"
                            placeholder="说明为何撤回或修正此条记录…"
                            value={correctReason}
                            onChange={(e) => setCorrectReason(e.target.value)}
                          />
                          <button
                            type="button"
                            className="px-btn px-btn--primary"
                            disabled={!correctReason.trim()}
                            onClick={() => {
                              void dispatchRouteAction({
                                type: 'correct',
                                evidenceId: ev.id,
                                reason: correctReason,
                              });
                              setCorrectingId(null);
                              setCorrectReason('');
                            }}
                          >
                            确认撤回
                          </button>
                          <button
                            type="button"
                            className="px-btn"
                            onClick={() => setCorrectingId(null)}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {typeof host.assess === 'function' && verificationFailed && (
                            <button
                              type="button"
                              className="px-btn px-btn--primary"
                              onClick={() =>
                                void requestAssessment({
                                  conversationId: ev.conversationId,
                                  turnId: ev.turnId,
                                  goal: ev.goal,
                                  ability: ev.ability,
                                  task: ev.task,
                                  ...(ev.hints ? { hints: ev.hints } : {}),
                                })
                              }
                            >
                              <RefreshCw size={12} />
                              <span>重新评估</span>
                            </button>
                          )}
                          {host.changeRoute && ev.status !== 'withdrawn' && (
                            <button
                              type="button"
                              className="px-btn"
                              onClick={() => setCorrectingId(ev.id)}
                            >
                              纠正 / 撤回此依据
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
