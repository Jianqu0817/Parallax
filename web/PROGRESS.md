# Gemini Neon · 前端工作台交付记录 (`web/PROGRESS.md`)

> 唯一可写范围：`D:\Parallax\web\`。生产入口 `web/src/mount.tsx`（`mountWorkbench` 与 `mountWorkbenchWithOptions`）保持与演示入口 `web/src/main.tsx` 严格分离。

## v0.1 · 已接通

- **状态**：已接通
- **入口与变动**：`web/src/mount.tsx`（`mountWorkbench`、`mountWorkbenchWithOptions`）、`web/src/components/`（工作台、阅读器、白板、Dialectica、沉浸课堂、独立评估）、`web/src/host/eventReducer.ts`、`web/src/state/workbenchStore.ts`。
- **实机验证与证据**：`npm run typecheck`、`npm test`（含 v0.1 8 项，全套 15/15 通过）、`npm run build`、`node tests/e2e-visual.mjs`（Edge + Playwright 实机渲染通过，截图在 `web/evidence/01..07-*.png`，`pageErrors=0`）。
- **v0.1 交接修复项（已收口）**：按会话隔离阅读位置/选段/草稿/笔记/Dialectica 状态；点击「问小Z」只绑定选区不覆盖草稿；`compare` 仅提交用户原话；引文回跳从真实资料元信息解析总页数；已结束回合禁用旧审批操作且决定回执表述准确为「决定已送达宿主」。

## v0.2 · 可接入（含 Codex A Windows 实包阻塞修复）

- **状态**：可接入（已完整消费 `contracts/v02.ts` 与 `contracts/v02.examples.ts`，已修复 Codex A `runtime/PROGRESS.md` 提及的空库死循环与长 UUID 表头问题）
- **入口与变动**：`web/src/components/LibraryPanel.tsx`、`web/src/components/PaperReader.tsx`（双篇并读、图表拖拽区域框选、`image_only`/`failed` 状态）、`web/src/components/Composer.tsx`（`Turn.sources`、`Turn.helpCeiling`、可读文献标题 + 短版号标签）、`web/src/state/workbenchStore.ts`（`libraryLoaded` 状态位与 `LibraryHost` 六个接口）。
- **Codex A 阻塞修复项**：
  1. 空库死循环修复：`workbenchStore` 新增 `libraryLoaded`（切换会话时随 `libraryDocs` 重置，首次 `host.library` 返回无论空否置 `true`），`LibraryPanel.tsx` 改为 `!libraryLoaded && !libraryLoading` 才触发自动拉取，彻底消除空库下「导入文件」按钮持续 disabled 的问题。
  2. 长 UUID 可读化：`LibraryPanel.tsx` 搜索对比表与缺证清单、`activePaperCard` 与 `Composer` 来源标签均优先按 `libraryDocs` 解析真实标题与短版号（超长 ID 兜底截断并保留 `title` 悬浮完整版本）。
- **实机验证与证据**：`npm run typecheck`、`npm test`（含空库不循环新单测，共 15/15 通过）、`npm run build`、`node tests/e2e-v02.mjs` 通过，截图位于 `web/evidence/v02/01-library-comparison-1920.png`、`02-dual-reader-region-1366.png`、`03-gap-and-failed-820.png`。
- **下一方（Codex A）**：已消除 `artifacts/v0.2-5CeV9z/failed.png` 阻塞，可直接重打或联调真实 `LibraryHost`。

## v0.3 · 可接入

- **状态**：可接入（已完整消费 `contracts/v03.ts`、`contracts/v03.examples.ts` 与 `AssessmentRequest.ability`）
- **入口与变动**：`web/src/components/RoadmapPanel.tsx`（动态任务图、临时短课分支与返回点恢复、路线调整批准/拒绝保留原主线、能力筛选与到期复习证据卡）、`web/src/components/Composer.tsx`（十种预设说明与 `L0–L5` 帮助深度上限）、`web/src/components/ConversationPanel.tsx`（能力维度评估选择）。
- **实机验证与证据**：`npm run typecheck`、`npm test`（15/15 通过）、`npm run build`、`node tests/e2e-v03.mjs` 通过，截图位于 `web/evidence/v03/01-roadmap-branch-1920.png`、`02-cognitive-cards-1366.png`。
- **下一方（Codex A）**：真实宿主注入 `LearningHost`（`route` / `changeRoute` / `coaching` / `abilities`）即可联调。

## v0.4 · 可接入（含 Codex A 权限策略与显式选材对齐）

- **状态**：可接入（已完整消费 `contracts/v04.ts` 与 `contracts/v04.examples.ts`，已对齐 Codex A 提出的退出策略与授权文案要求）
- **入口与变动**：`web/src/components/ResearchPanel.tsx`、`web/src/components/TopBar.tsx`、`web/src/state/workbenchStore.ts`。
- **Codex A 对齐修复项**：
  1. `setBackgroundExitPolicy(policy)` 已调用 `host.setExitPolicy?.(policy)` 实时同步退出策略。
  2. 统一待授权卡片与按钮文案为「批准本次操作」（同时覆盖 Crossref 公开检索授权与受控合成实验授权，不将 Crossref 检索误称为实验）。
  3. 长期研究问题新增「粘贴已有问题 ID」输入栏，可直接调用 `saveQuestion(original, pastedQuestionId)` 关联跨会话问题，不依赖列出其他会话隐私数据。
  4. 发起研究表单移除默认取前两篇 `libraryDocs` 的行为，改由显式勾选/沿用 `selectedCompareSources` 指定 `ResearchRequest.sources`。
- **实机验证与证据**：`npm run typecheck`、`npm test`（15/15 通过，含 `setExitPolicy` 与 `saveQuestion` 跨会话测试）、`npm run build`、`node tests/e2e-v04.mjs` 通过，截图位于 `web/evidence/v04/01-question-and-tasks-1920.png`、`02-narrow-and-deny-820.png`。
- **下一方（Codex A）**：真实宿主注入 `ResearchHost`（`research` / `saveQuestion` / `startResearch` / `controlResearch`）与 `setExitPolicy` 即可联调。

## v0.5 · 可接入（含 Codex A 实包联调 4 项收口）

- **状态**：可接入（已完整消费 `contracts/v05.ts`、`contracts/v05.examples.ts` 及 `contracts/v0.ts` 新增 `Turn.recall`）
- **入口与变动**：
  - `web/src/components/ResearchPanel.tsx`：已完成研究实验（`task.status === 'completed' && task.observation`）新增显式「保存实验结果到记忆中心」与「前往记忆中心查看」（调用 `updateMemory(id, { type: 'save', item: { kind: 'observation', text: task.observation, taskId: task.id, questionId: task.questionId } })`）；长期问题卡片同步提供「保存问题到记忆中心」；未设置时绝不自动保存普通对话。
  - `web/src/components/MemoryPanel.tsx`：Aufheben 记忆中心（范围与工作区隔离控制 `isolated` / `current` / `selected` / `global`、外部文件差异 `Before / After` 采纳与放弃、快速保存原话支持可选「关联研究问题」下拉选择且默认不绑定、偏好录入、按来源分类过滤、认识修订时间线 `supersedes` / `conditions`、撤回与重建索引、单来源支持撤销、导出预览与导入核对，卡片直接标出 `#questionId` 与 `#taskId`）。
  - `web/src/components/Composer.tsx` & `web/src/state/workbenchStore.ts`：显式「回查改判」开关默认不指定问题（`<select>` 默认空值「不指定问题（全部历史）」），绝不自动填入第一个研究问题，仅在用户主动点选时附带 `Turn.recall.questionId`。
  - **旧宿主能力降级隐藏（v0.2 – v0.4 兼容）**：`Sidebar.tsx`、`App.tsx`、`ImmersiveStage.tsx`、`TopBar.tsx`、`LibraryPanel.tsx`、`ResearchPanel.tsx`、`MemoryPanel.tsx`、`PaperReader.tsx`、`Composer.tsx` 已按 `host.library` / `searchSources` / `route` / `research` / `saveQuestion` / `startResearch` / `setExitPolicy` / `memory` / `updateMemory` 是否存在自动隐藏不可用侧栏入口、工作区标签与操作按钮（全能力演示环境与 v0.5 宿主不受影响）。
  - `web/src/host/demoHost.ts`：完整模拟 `MemoryHost`（含 `observation` 来源标注、`withdraw` 后 `rebuild` 永不复活、`isolated` 隐藏跨会话条目与外部差异、`revokeSource` 标为 `unsupported`、`acceptEdit` / `discardEdit`）。
- **实机验证与证据**：`npm run typecheck`、`npm test`（15/15 通过，含 `v05-memory.test.mjs` 新增实验保存、可选 `questionId`、无默认问题回查与精简 v0.2 宿主降级验证）、`npm run build`、`node tests/e2e-v02.mjs`、`node tests/e2e-v03.mjs`、`node tests/e2e-v04.mjs`、`node tests/e2e-v05.mjs`、`node tests/e2e-visual.mjs` 全部通过（`pageErrors = 0`），截图位于 `web/evidence/v05/01-memory-timeline-1920.png`、`02-isolation-and-diff-1366.png`、`03-dark-research-memory-1366.png`。
- **下一方（Codex A）**：真实宿主按实际版本注入可选扩展接口及 `Turn.recall` 消费即可完成全版本桌面兼容集成。

## 2026-12-15 · 500K 预设与当前讨论 · 可接入

- 在「外观与偏好 → 模型配置」中，只有 GLM-5.3-Flash 提供「学习与研究 · 500K」。选择并保存后提交 `contextProfile: "study-500k"`、`contextWindow: 500000`、`maxTokens: 65536`。当前配置与思考策略来自宿主回读；未保存的选择不宣称生效。
- 工作台、纯研究和课堂复用「当前讨论」。查看与纠正只调用 `getDiscussion` / `correctDiscussion`，清除传空字符串。仅收到活动回合的 `context: compacting` 时显示整理提示；`ready` 或终止即移除。
- 「讨论方式 → 关闭资料检索」优先于勾选文献，发 `sources: []` 并保留选段。选择按会话保存，手动恢复后重新使用原勾选项。
- 在 web/ 运行 `npm test`（36/36）、`npm run build -- --outDir build/context500` 和 `node tests/e2e-context500.mjs` 通过。Edge 使用独立端口 5188 和合成宿主，走 `mountWorkbench`，验证载荷、回读、取消、纠正失败与重试、清除和检索开关。[截图 6 张](evidence/context500/)：900×620、1366×768、1920×1080，浅色、夜色、课堂。
- 宿主负责验证桌面重启持久化、用户纠正传至下一轮、真实出站参数、用量和整理效果。前端浏览器验证不接真实服务。

## 1.2.0-beta.2 · 小Z 表情与口型（已接通）

工作台与沉浸课堂共用 useXiaoZCue；只按当前回合实时新增的非空正文开口。超过 650 ms 没有新正文转闭口思考，确认时安静等候，结束即恢复默认。历史回放不写入实时输出时间。typecheck、48 项 web 测试通过；打包验证见 artifacts/preview-1.2.0/motion/。
待办：从 Classic 移植语音播放。启用语音时用实际播放的音量驱动已有 mouth 输入，停播、打断和切换会话清零；未启用时继续跟随正文。

## 1.2.0-beta.3 · 沉浸课堂与语音（本地已接通）

- 沉浸课堂复用 Classic BeatPlayer 的断句思路，在 web/src/components/dialogueBeats.ts 实现约 50 字的语意分页。大字台词、点空白/空格继续、前后翻页，右上“全局浏览”按轮显示原文，常规正文高亮当前段，结构化内容单独定位。左侧对话仍提供审批、引用等操作。
- web/src/voice/ 从 Classic 的 audioEngine.ts、stageSpeechText 迁入播放与文字清理逻辑。手动、仅课堂自动、全局自动三档；沉浸模式朗读当前段，不自动翻页。沿用文字口型，按最新要求不接音量驱动。默认手动。
- 类型检查及 web 52 项通过。实拍在 artifacts/preview-1.2.0/voice/test-0nwczP/（class、settings、history、small），切换 900×620 桌面窗口检查了末段和输入。预览与正式合成使用同一播放器。

## 1.2.0-beta.4 · 统一设置（已接通）

侧栏「设置」、收起导航后的左下角和课堂输入行左侧共用 SettingsButton。SettingsCenter 集中外观、模型与联网、语音、课堂场景、学习数据和关于。语音和模型页切换不丢草稿，关闭再打开读回已保存设置；场景写入原有本地偏好。前端类型与 52 项测试通过。独立桌面验收脚本见 artifacts/preview-1.2.0/settings/，覆盖设置入口、表单、课堂视图和窄窗、取消清空。试听仅用合成流验证播放和切页停止。

## v2 · 工作区与实时工具回执（可接入）

- 工作台、沉浸课堂共用「设置 → 工作区」，资料库可直达。读取 AgentHost 快照，按回执显示绑定、指令信任、Skills、增量同步、历史撤销和当前对话后台任务。核查任务恢复前提示主模型费用。
- 「自动同步新增与变更」默认关，独立于手动同步的共享范围，只导入开启该设置的对话。挂载时订阅 onAgentChange，仅刷新当前对话，完成同步再刷新资料库，卸载时取消订阅。合成宿主验证了自动同步开关、通知隔离、期间草稿不变与解绑后重绑默认关闭。
- 实时成功的 ToolActivity.effect 更新业务数据、单页与并读、笔记、待核问题和学习返回点。历史回放不执行操作。表单切页保留草稿；小Z的笔记有原文时仅送原文辨析，没有原文时请学生自己写判断。
- 在 web/ 运行 npm run typecheck、npm test（54 项）和 node tests/e2e-agent.mjs 通过。Edge 以合成宿主覆盖仅阅读切换、目录与任务、确认和拒绝、对话和手稿草稿、并读、课堂窄窗，截图在 artifacts/v2-ui/。Electron 实包、真实目录与后台执行由集成方验证。
