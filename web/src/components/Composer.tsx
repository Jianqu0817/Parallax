import { currentStance, quickStances } from '../state/quickStances.ts';
import { useState } from 'react';
import { FileText, History, Scale, Send, SlidersHorizontal, Square, X } from 'lucide-react';
import type { Activity, Help, Turn } from '../../../contracts/v0.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { submitTextarea } from './shortcuts.ts';
import { DiscussionButton } from './DiscussionButton.tsx';

const ACTIVITIES: { value: Activity; label: string; desc: string }[] = [
  { value: 'auto', label: '自动判断', desc: '结合当前文本与问题，选择最合宜的回应节奏' },
  { value: 'read', label: '安静伴读', desc: '阅读时不打扰，仅在你划选或提问时回应' },
  { value: 'discuss', label: '自由讨论', desc: '围绕直觉与思路展开交流，不附带考核' },
  { value: 'lesson', label: '系统梳理', desc: '从基础直觉搭起清晰路径，讲透后回到原处' },
  { value: 'diagnose', label: '观点诊断', desc: '先复述你的论点，再定位首个存疑前提或边界' },
  { value: 'socratic', label: '苏格拉底追问', desc: '每次只追问一个关键条件，保留你的推导空间' },
  { value: 'teach_back', label: '复述检验', desc: '听你把概念讲一遍，针对缺失环节追问' },
  { value: 'debate', label: '严格辨析', desc: '构造反例、核对原文口径并提出判别检验' },
  { value: 'experiment', label: '受控实验', desc: '先明确预测与对照条件，再运行验证' },
  { value: 'practice', label: '提示练习', desc: '按渐进线索提示，不直接替代作答' },
  { value: 'research', label: '研究探索', desc: '先听你的猜想，再对照文献、反例与待验证问题' },
  { value: 'custom', label: '自定义要求', desc: '写下你希望的回应方式（不改变授权范围）' },
];

const HELP_LABELS: Record<Help, string> = {
  0: '仅倾听',
  1: '只做澄清',
  2: '追问条件',
  3: '只给线索',
  4: '一起推导',
  5: '仅明确委托时交付',
};

const ACTION_LABELS: Record<Turn['action'], string> = {
  ask: '提问',
  compare: '辨析',
  delegate: '交给小Z',
};

export function Composer() {
  const host = useWorkbenchStore((s) => s.host);
  const draftText = useWorkbenchStore((s) => s.draftText);
  const activity = useWorkbenchStore((s) => s.activity);
  const customInstruction = useWorkbenchStore((s) => s.customInstruction);
  const helpCeiling = useWorkbenchStore((s) => s.helpCeiling);
  const composerAction = useWorkbenchStore((s) => s.composerAction);
  const stance = currentStance({activity, action: composerAction, helpCeiling});
  const disableAutoRetrieval = useWorkbenchStore((s) => s.disableAutoRetrieval);
  const selectedAnchor = useWorkbenchStore((s) => s.selectedAnchor);
  const selectedCompareSources = useWorkbenchStore((s) => s.selectedCompareSources);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const researchSnapshot = useWorkbenchStore((s) => s.researchSnapshot);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const plainEnterSubmit = useWorkbenchStore((s) => s.plainEnterSubmit);

  const [modeOpen, setModeOpen] = useState(false);
  const [recallEnabled, setRecallEnabled] = useState(false);
  const [recallQuestionId, setRecallQuestionId] = useState('');

  const setDraftText = useWorkbenchStore((s) => s.setDraftText);
  const setActivity = useWorkbenchStore((s) => s.setActivity);
  const setCustomInstruction = useWorkbenchStore((s) => s.setCustomInstruction);
  const setHelpCeiling = useWorkbenchStore((s) => s.setHelpCeiling);
  const setComposerAction = useWorkbenchStore((s) => s.setComposerAction);
  const applyQuickStance = useWorkbenchStore((s) => s.applyQuickStance);
  const setDisableAutoRetrieval = useWorkbenchStore((s) => s.setDisableAutoRetrieval);
  const setSelectedAnchor = useWorkbenchStore((s) => s.setSelectedAnchor);
  const toggleCompareSource = useWorkbenchStore((s) => s.toggleCompareSource);
  const pickAndOpenSource = useWorkbenchStore((s) => s.pickAndOpenSource);
  const submitTurn = useWorkbenchStore((s) => s.submitTurn);
  const cancelActiveTurn = useWorkbenchStore((s) => s.cancelActiveTurn);
  const createDialectica = useWorkbenchStore((s) => s.createDialectica);
  const runDialecticaCompare = useWorkbenchStore((s) => s.runDialecticaCompare);

  const canSend = !!draftText.trim() && !activeTurnId;
  const activeActivity = ACTIVITIES.find((a) => a.value === activity) ?? ACTIVITIES[0];
  const hasLockedChoices =
    activity !== 'auto' ||
    composerAction !== 'ask' ||
    helpCeiling !== undefined ||
    disableAutoRetrieval ||
    recallEnabled;

  return (
    <div className="px-composer-dock">
      <form
        className="px-composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSend) return;
          // Sending a question, even a critical one, does not declare a thesis.
          // Only the explicit 辨析 action below creates a saved claim.
          const explicitQuestionId = recallQuestionId.trim() || undefined;
          const useRecall = !!host.memory && (recallEnabled || draftText.trimStart().startsWith('/回顾'));
          void submitTurn(
            useRecall
              ? {
                  recall: {
                    ...(explicitQuestionId ? { questionId: explicitQuestionId } : {}),
                    history: true,
                  },
                }
              : undefined,
          );
          if (recallEnabled) setRecallEnabled(false);
        }}
      >
        {(selectedAnchor || selectedCompareSources.length > 0 || hasLockedChoices) && (
          <div className="px-composer__context">
            {selectedAnchor && (
              <span className="px-chip">
                <span className="px-chip__text">
                  第 {selectedAnchor.page} 页{selectedAnchor.region ? '框选' : '引文'}：
                  {selectedAnchor.quote ? `「${selectedAnchor.quote}」` : '图像区域定位'}
                </span>
                <button
                  type="button"
                  aria-label="移除选段引用"
                  onClick={() => setSelectedAnchor(null)}
                >
                  <X size={12} />
                </button>
              </span>
            )}
            {selectedCompareSources.map((ref) => {
              const matched = libraryDocs.find(
                (d) => d.resourceId === ref.resourceId && d.revision === ref.revision,
              );
              const label = matched?.title || ref.resourceId;
              return (
                <span key={`${ref.resourceId}@${ref.revision}`} className="px-chip">
                  <span className="px-chip__text" title={label}>
                    {disableAutoRetrieval ? '暂不检索' : '对比文献'}：{label}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除 ${label}`}
                    onClick={() => toggleCompareSource(ref)}
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
            {composerAction !== 'ask' && (
              <span className="px-chip">
                <span className="px-chip__text">方式：{ACTION_LABELS[composerAction]}</span>
                <button
                  type="button"
                  aria-label="恢复默认提问方式"
                  onClick={() => setComposerAction('ask')}
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {activity !== 'auto' && (
              <span className="px-chip">
                <span className="px-chip__text">活动：{activeActivity.label}</span>
                <button
                  type="button"
                  aria-label="恢复自动活动"
                  onClick={() => setActivity('auto')}
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {helpCeiling !== undefined && (
              <span className="px-chip">
                <span className="px-chip__text">介入：{stance?.id === 'direct' ? '讲解，不代做' : HELP_LABELS[helpCeiling]}</span>
                <button
                  type="button"
                  aria-label="恢复自动介入"
                  onClick={() => setHelpCeiling(undefined)}
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {stance && stance.id !== 'auto' && (
              <span className="px-chip">
                <span className="px-chip__text">偏好：{stance.label}</span>
                <button type="button" aria-label="清除快捷节奏" onClick={() => applyQuickStance('auto')}>
                  <X size={11} />
                </button>
              </span>
            )}
            {disableAutoRetrieval && (
              <span className="px-chip">
                  <span className="px-chip__text">
                    {selectedAnchor?.region ? '仅使用选段，不发图' :
                      selectedAnchor ? '仅用所选片段，不查整页' : '已关闭资料检索'}
                  </span>
                <button
                  type="button"
                  aria-label="恢复自动检索资料"
                  onClick={() => setDisableAutoRetrieval(false)}
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {recallEnabled && (
              <span className="px-chip">
                <span className="px-chip__text">回查改判：开启</span>
                <button
                  type="button"
                  aria-label="关闭回查改判"
                  onClick={() => setRecallEnabled(false)}
                >
                  <X size={11} />
                </button>
              </span>
            )}
          </div>
        )}

        <textarea
          aria-label="输入问题或自己的判断"
          placeholder={
            composerAction === 'compare'
              ? '写下你的判断与推理，提交后将保留原话并与小Z 对照…'
              : '向小Z 提问，或记下此刻的想法…'
          }
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => submitTextarea(e, canSend, plainEnterSubmit)}
        />

        {activity === 'custom' && (
          <input
            type="text"
            className="px-custom-instr"
            aria-label="自定义教学指令"
            placeholder="例如：我讲思路，你只指出第一处推不下去的地方"
            value={customInstruction}
            onChange={(e) => setCustomInstruction(e.target.value)}
          />
        )}

        <div className="px-composer__bar">
          <div className="px-composer__controls">
            <button
              type="button"
              className="px-btn"
              onClick={() => void pickAndOpenSource(1)}
              title="打开资料"
            >
              <FileText size={13} />
              <span>打开资料</span>
            </button>

            <button
              type="button"
              className={`px-btn ${hasLockedChoices ? 'px-icon-btn--accent' : ''}`}
              aria-expanded={modeOpen}
              onClick={() => setModeOpen((v) => !v)}
            >
              <SlidersHorizontal size={13} />
              <span>讨论方式</span>
            </button>

            <DiscussionButton />

            {host.memory && (
              <button
                type="button"
                className={`px-btn ${recallEnabled ? 'px-btn--primary' : ''}`}
                aria-pressed={recallEnabled}
                title="回查曾经改判或修订过的认识历程（也可直接输入 /回顾）"
                onClick={() => setRecallEnabled((v) => !v)}
              >
                <History size={13} />
                <span>{recallEnabled ? '回查改判：开' : '回查改判'}</span>
              </button>
            )}

            {host.memory && recallEnabled && host.research && (researchSnapshot?.questions?.length ?? 0) > 0 && (
              <select
                aria-label="选择回查问题"
                className="px-select"
                value={recallQuestionId}
                onChange={(e) => setRecallQuestionId(e.target.value)}
              >
                <option value="">全部认识历程</option>
                {researchSnapshot!.questions.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.original.slice(0, 22)}
                  </option>
                ))}
              </select>
            )}

            {modeOpen && (
              <div className="px-popover px-popover--up px-mode-popover" aria-label="讨论方式设置">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="px-popover__title">讨论方式与介入深度</span>
                  <button
                    type="button"
                    className="px-icon-btn"
                    style={{ minHeight: 24, minWidth: 24, padding: 2 }}
                    aria-label="收起讨论方式"
                    onClick={() => setModeOpen(false)}
                  >
                    <X size={13} />
                  </button>
                </div>

                <div className="px-popover__title">快捷节奏</div>
                <div className="px-mode-grid" style={{ flexWrap: 'wrap' }}>
                  {quickStances.map((st) => {
                    const isActive = st.id === stance?.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        className={`px-btn ${isActive ? 'px-btn--primary' : ''}`}
                        style={{ fontSize: 11.5, minHeight: 26, padding: '0 8px' }}
                        onClick={() => applyQuickStance(st.id)}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>

                <div className="px-popover__title">本轮动作</div>
                <div className="px-mode-grid">
                  {(['ask', 'compare', 'delegate'] as Turn['action'][]).map((act) => (
                    <button
                      key={act}
                      type="button"
                      className={`px-btn ${composerAction === act ? 'px-btn--primary' : ''}`}
                      onClick={() => setComposerAction(act)}
                    >
                      {ACTION_LABELS[act]}
                    </button>
                  ))}
                </div>

                <div className="px-popover__title">互动活动</div>
                <select
                  aria-label="学习活动模式"
                  className="px-select"
                  value={activity}
                  onChange={(e) => setActivity(e.target.value as Activity)}
                >
                  {ACTIVITIES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <div style={{ fontSize: 11.5, color: 'var(--color-ink-soft)' }}>
                  {activeActivity.desc}
                </div>

                <div className="px-popover__title">帮助深度上限</div>
                <select
                  aria-label="帮助深度上限"
                  className="px-select"
                  value={helpCeiling === undefined ? 'auto' : String(helpCeiling)}
                  onChange={(e) => {
                    const v = e.target.value;
                    setHelpCeiling(v === 'auto' ? undefined : (Number(v) as Help));
                  }}
                >
                  <option value="auto">自动匹配</option>
                  <option value="0">仅倾听</option>
                  <option value="1">只做澄清</option>
                  <option value="2">追问条件</option>
                  <option value="3">只给线索</option>
                  <option value="4">一起推导</option>
                  <option value="5">仅明确委托时交付</option>
                </select>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 12,
                    marginTop: 6,
                    cursor: 'pointer',
                  }}
                >
                  <span>仅使用选段，不查资料库、路径或网络</span>
                  <input
                    type="checkbox"
                    checked={disableAutoRetrieval}
                    onChange={(e) => setDisableAutoRetrieval(e.target.checked)}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="px-composer__actions">
            {draftText.trim() && !activeTurnId && (
              <button
                type="button"
                className="px-btn"
                onClick={() => {
                  const id = createDialectica(draftText, selectedAnchor);
                  setDraftText('');
                  void runDialecticaCompare(id);
                }}
              >
                <Scale size={13} />
                <span>辨析</span>
              </button>
            )}

            {activeTurnId ? (
              <button
                type="button"
                className="px-btn px-btn--danger"
                onClick={() => void cancelActiveTurn()}
              >
                <Square size={12} />
                <span>停止</span>
              </button>
            ) : (
              <button type="submit" className="px-btn px-btn--primary" disabled={!canSend}>
                <Send size={13} />
                <span>发送</span>
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
