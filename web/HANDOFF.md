# Parallax (`web/`) 前端交付说明 · HANDOFF

## 四行交件摘要

- **覆盖版本与核心路径**：已完成 v0.1 至 v0.5 全部前端能力交付：默认对话与论文精读工作台 → Capiton 资料库与双语跨论文检索对比 / 双篇并读 / 图表框选（v0.2）→ 动态学习路线与短课分支返回点 / 十种活动与 `L0–L5` 帮助深度 / 能力维度评估与证据式认知卡（v0.3）→ Objet a 独立研究问题与 Praxis 后台任务/合成回放实验授权控制（v0.4）→ Aufheben 记忆中心、范围隔离、修订时间线、外部文件差异核对与 `/回顾` 历史回查开关（v0.5）。
- **改动范围与入口**：严格仅写入 `D:\Parallax\web\`（含独立 `web/package.json` 与 `web/package-lock.json`）。生产宿主挂载入口为 `web/src/mount.tsx`（`mountWorkbench` 与 `mountWorkbenchWithOptions`）；显式合成演示入口为 `web/src/main.tsx`（使用 `web/src/host/demoHost.ts` 与 `../contracts/*.examples.ts`），二者严格隔离。
- **所用协议版本、复现命令和实际结果**：直接消费并对齐 `contracts/v0.ts`、`v02.ts`、`v03.ts`、`v04.ts`、`v05.ts` 及其 `*.examples.ts`。在 `D:\Parallax\web` 下最新一轮实测：`npm run typecheck`、`npm test`（15/15 全通）、`npm run build`（Vite 构建通过）、`node tests/e2e-visual.mjs`（Edge + Playwright 实机渲染通过，6+1 张截图在 `web/evidence/`）、`node tests/e2e-v02.mjs`（3 张截图在 `web/evidence/v02/`）、`node tests/e2e-v03.mjs`（2 张截图在 `web/evidence/v03/`）、`node tests/e2e-v04.mjs`（2 张截图在 `web/evidence/v04/`）、`node tests/e2e-v05.mjs`（3 张截图在 `web/evidence/v05/`）全部 `pageErrors=0`。
- **与 Codex A 对齐的集成修复**：已解决 `runtime/PROGRESS.md` 提出的 v0.2 空库死循环（`libraryLoaded` 状态守卫）与长 UUID 表头可读化、v0.4 `host.setExitPolicy` 接入、统一「批准本次操作」授权按钮、粘贴外部 `questionId` 跨会话关联、显式选材不自动塞入前两篇，以及 v0.5 `/回顾` 与 `Turn.recall` 信号兼容。

---

## 一、已完成能力分版总览（v0.1 – v0.5）

1. **v0.1 基础工作台、三种显示形态与 Dialectica**：
   - React 19 + TypeScript 5.9 + Vite 7 独立前端工程，端口固定 `127.0.0.1:5173`。
   - **专注工作台 / 沉浸课堂 / 纯研究环境**无缝切换，保留同一会话状态、`scrollTop`、选中锚点与草稿；明暗双主题与五套色板实时切换，纯研究模式完全卸载小Z人物视觉表现。
   - **论文静读与引用回跳**：翻页浏览仅调用 `readPage`/`pageView`，`host.run` 零触发；引用回跳支持自动保存返回书签并高亮原句；幂等 `eventReducer` 严格按单调递增 `seq` 归约事件。
   - **Dialectica 辨析与独立评估**：保留用户原命题不被覆盖，按需接入 `host.assess`（支持 `ability` 维度）与真实宿主反馈（等待授权/拒绝/中断/失败/不可用）。

2. **v0.2 Capiton 资料库、双篇并读与图表框选**：
   - 接入 `LibraryHost`（`library` / `importSources` / `pageView` / `selectRegion` / `searchSources` / `paperCard`）。
   - 修复空库首次打开反复刷新导致「导入文件」禁用问题；检索结果比较表与缺证清单优先显示可读文献标题与短版号。
   - 支持 PDF 图文浏览、SVG 图表区域拖拽框选（含纯图扫描件空引文坐标定位 `Region`）、双篇并排精读（`dualReadEnabled`）及论文卡初读/深读/用户纠错。

3. **v0.3 动态学习路线与证据式认知卡**：
   - 接入 `LearningHost`（`route` / `changeRoute` / `coaching` / `abilities`）。
   - 支持动态任务节点调整、临时短课分支与 `returnPoint` 返回恢复（精确恢复页码、选段、`scrollTop`、草稿、活动与 `helpCeiling`）、建议批准/拒绝保留原主线（`rejectedProposals` 去重不重复弹出）。
   - Composer 展示 10 种预设活动 + `custom` 说明与 `L0–L5` 帮助深度上限；能力面板按维度/到期过滤认知证据卡并支持用户撤回纠错。

4. **v0.4 Objet a 独立问题与 Praxis 受托研究**：
   - 接入 `ResearchHost`（`research` / `saveQuestion` / `startResearch` / `controlResearch`）及 `host.setExitPolicy`。
   - 支持独立长期问题跨会话关联（列表勾选或手动粘贴已有 `questionId`）、显式挑选纳入研究的文献版本、暂停/恢复/取消/中途收窄范围（`narrow`）、按次等待「批准本次操作」（同时适用于 Crossref 公开检索与受控合成实验）与拒绝保留已完成证据；计划/审查/实测观察产物/推断边界分栏清晰呈现，不阻塞右侧前台讨论。

5. **v0.5 Aufheben 记忆中心、范围隔离与历史回查**：
   - 接入 `MemoryHost`（`memory` / `updateMemory`）与 `Turn.recall`（`contracts/v0.ts`）。
   - 清晰区分不同来源条目（`idea` / `opinion` / `claim` / `observation` / `preference` / `ability`），支持基于旧结论改判（`supersedes` + 成立条件 `conditions`）、单来源支持撤销（`revokeSource` → `unsupported`）、撤回防复活（`withdraw` + `rebuild`）。
   - 研究面板支持把已完成实验（`kind: "observation", taskId, questionId`）与独立研究问题（`kind: "idea", questionId`）显式保存到记忆中心；保存个人 `idea` 可选关联研究问题（默认不绑定）；Composer「回查改判」默认发送不带 `questionId` 的全历史回查，绝不自动填入第一个研究问题。
   - 范围控制严格执行 `isolated`（不展示跨会话条目或外部差异）、`current`、`selected`、`global`；外部文件修订差异呈现 `Before / After` 并需人工确认采纳或放弃。
   - 跨版本侧栏入口、工作区标签与操作均严格按当前宿主实际接口存在性自动显隐，不在旧宿主（v0.2–v0.4）暴露不可执行的功能。

---

## 二、演示模式与正式宿主边界说明

- **正式宿主集成方式**：
  ```ts
  import { mountWorkbench } from './web/src/mount';
  const unmount = mountWorkbench(document.getElementById('root')!, realDesktopHost);
  ```
  - `web/src/mount.tsx` 不含任何 `demoHost` 回退逻辑；所有新增能力均按 `contracts/*.ts` 的可选接口（`Partial<LibraryHost>`、`Partial<LearningHost>`、`Partial<ResearchHost>`、`Partial<MemoryHost>`）渐进启用，宿主未实现对应方法时前端优雅隐藏或提示「当前宿主未提供接口」，不伪造成功状态。
  - 小Z WebGL2 资产使用相对路径 `./assets/personas/zhipu_xiaoz/...`，打包时需保持 `web/dist/` 目录完整随桌面壳分发。
  - `contracts/v0.ts` 已正式声明 `Turn.recall?: { history: boolean; questionId?: string }`，前端直接按契约发送（默认不指定 `questionId`）。

---

## 三、实机截图验收索引（`web/evidence/`）

- **v0.1 基线（`web/evidence/`）**：
  - `01-workbench-default-1920.png`、`02-paper-qa-and-citation-1366.png`、`03-blackboard-and-dialectica-1920.png`、`04-immersive-classroom-1920.png`、`05-research-mode-dark-1366.png`、`06-states-approval-narrow-820.png`、`07-formal-assessment-1366.png`
- **v0.2 资料与双读（`web/evidence/v02/`）**：
  - `01-library-comparison-1920.png`、`02-dual-reader-region-1366.png`、`03-gap-and-failed-820.png`
- **v0.3 路线与认知（`web/evidence/v03/`）**：
  - `01-roadmap-branch-1920.png`、`02-cognitive-cards-1366.png`
- **v0.4 科研工作台（`web/evidence/v04/`）**：
  - `01-question-and-tasks-1920.png`、`02-narrow-and-deny-820.png`
- **v0.5 记忆中心（`web/evidence/v05/`）**：
  - `01-memory-timeline-1920.png`、`02-isolation-and-diff-1366.png`、`03-dark-research-memory-1366.png`
