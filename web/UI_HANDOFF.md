# Parallax 1.0 · Clair 澄明前端交付说明 (`web/UI_HANDOFF.md`)

## RC4 视觉与角色体验升级（2026-12-15）

> **状态与边界说明**：本轮仅修改 `D:\Parallax\web\`，已完成小Z 场景化三形态重设计、B 方案多尺寸应用图标生成接口及浏览器/WebGL2 多分辨率实测（全部通过）；**Windows 桌面端集成（主窗/托盘图标、`.exe`/快捷方式/安装与卸载程序图标）、`npm run build:rc2` / `build:release`、桌面真宿主验收及 GitHub Release** 待 Codex 接入处理。

### 1. 任务一：小Z 场景化形象系统升级（保留 LangCore/WebGL2 与全量状态）

| 场景 / 模块 | 修改文件 (`web/`) | 核心实现与视觉行为 |
| :--- | :--- | :--- |
| **偏好迁移与三态状态** | `src/state/preferences.ts`、`src/state/workbenchStore.ts` | 新增 `ImmersiveFraming = 'half' \| 'full'` 与版本标记 `IMMERSIVE_FRAMING_VERSION = 4`：旧版本存档（即使含 `closeup: false`）加载时强制迁移至 **RC4 新默认值 `'half'`**，同时完整保留 `theme`、`palette`、`fontScale`、`reducedMotion`、`xiaoZMode`、`xiaoZPos`、`xiaoZScale` 等既有偏好；新增 `readingCompanionForm`（`'avatar' \| 'half'`）支持阅读场景会话内临时切换且绝不重建 `conversationId` 或丢失页码/草稿/权限/笔记。 |
| **平滑镜头插值与语义重构** | `src/theme/langcoreAvatar.ts`、`src/theme/LangCoreAvatarEngine.tsx`、`src/components/XiaoZAvatar.tsx` | `LangCoreAvatarEngine` 在渲染帧内按指数趋近平滑过渡 `zoom` 与 `panY`（`half` ↔ `full` 切换**不卸载 WebGL 上下文、不重载贴图、零闪烁**，`reducedMotion` 下直接落位）；`XiaoZAvatar` 新增 `framing?: 'full' \| 'half' \| 'avatar'` 并输出 `data-framing`、`data-closeup`、`data-rig="langcore" \| "sprite"`；`avatar` 形态仅渲染轻量头像。 |
| **沉浸课堂默认半身** | `src/components/ImmersiveStage.tsx`、`src/theme/immersive.css` | 1）默认启用**半身动态立绘**，顶部 HUD 将原「近景/远景」升级为显式 `半身` / `全身` 分段切换组（`role="group" aria-label="小Z 形象视角"`）；<br>2）`.vn-stage__cast[data-framing="half"]` 配合底部柔化渐变遮罩在腰际自然过渡，完整保留头顶、耳朵、发饰轮廓与上身手势且不遮挡对白框；<br>3）尊重工作台 `xiaoZMode === 'hidden'` 偏好，并在窄屏（`<= 960px` 或 `<= 660px`，含 `900×620`）自动隐藏立绘并切换底部对白栏精致头像（`.vn-dock__avatar`）。 |
| **普通工作台 / 静读 / 窄屏 / 纯研究** | `src/components/XiaoZCompanion.tsx`、`src/App.tsx`、`src/components/TopBar.tsx`、`src/components/Sidebar.tsx` | 1）**普通工作台**（`1920×1080`、`1366×768` 等宽屏）：默认**全身动态立绘**，支持自由拖动、缩放、切换半身/全身、收起为头像、位置复位及隐藏，且修复窗口缩放（如 `1920×1080` → `1366×768`）时默认坐标未重算的定位问题；<br>2）**论文阅读 / 双文对照 / 笔记高密度场景**：默认自动收起为精致**头像**，静读零打扰；宽屏下可通过顶栏/侧栏一键切出**紧凑半身**（`136×172`），仍保留右侧安全留白；<br>3）**窄屏（`900×620`）**：自动切为头像，顶栏次要文本响应式收敛（`<= 1060px`），输入/翻页/引用控件与顶栏零碰撞；严格尊重手动隐藏偏好，放大窗口不擅自重现；<br>4）**纯研究视图**：完全卸载小Z，释放渲染资源。 |
| **统一消息头像规范** | `src/components/ConversationPanel.tsx`、`src/theme/avatar.css`、`src/theme/workbench.css` | 对话消息头像（`.px-msg-ai__avatar`，`28×28`）、空阅读头像（`40×40`）、侧栏头像（`34×34`）、顶栏及窄屏对白头像（`20–26`）统一为 Clair 青蓝渐变底与明暗主题自适应边框环，构图聚焦眉眼与双耳（`object-position: center 22%`）。 |

### 2. 任务二：统一 Parallax B 方案应用图标与生成接口

- **Web 品牌入口与 Favicon**：已核查全站品牌入口（`index.html`、`Sidebar`、`TopBar`、`ImmersiveStage`、`ConversationPanel`、`BrandSplash`、`BrandSpinner`）100% 统一为 `B.svg` / `B-horizontal.svg` / `B-signature.svg`，**零处使用小Z头像作软件品牌图标**；`web/index.html` 已补充 `parallax.png`（`256×256`）与 `parallax.ico` 图标声明。
- **可复用图标生成器（`web/brand-icon.mjs`）**：仅依赖 Node 内置模块与根目录已有 `@napi-rs/canvas`，导出：
  ```js
  export const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];
  export async function writeBrandIcons(outDir): Promise<{ pngPath: string; icoPath: string }>
  ```
  - 同时支持 CLI：`node web/brand-icon.mjs <outDir>`，已生成预览静态副本至 `web/public/brand/parallax.ico` 与 `web/public/brand/parallax.png`。
  - 严格保留 `B.svg` 透明背景、中心 `D` 形视差开孔及 `#47D6C8` / `#1987CF` / `#084E84` 配色；`16/24/32px` 采用像素网格对齐以保持任务栏锐利度，`48/64/128/256px` 采用矢量等比绘制；`parallax.ico` 封装 `16..128px` 32-bit BGRA `BITMAPINFOHEADER` DIB（含 4 字节对齐 AND 掩码）+ `256px` PNG 帧。

### 3. RC4 验证结果与证据（浏览器 / Node，区别于桌面实包）

| 检查项 | 运行命令 | 最新结果与核心产出 |
| :--- | :--- | :--- |
| 类型检查 | `npm run typecheck` | 通过（0 错误） |
| 单元测试全集 | `npm test` (`node --test tests/*.test.mjs`) | **40/40 通过**（含新增 `tests/brand-icon.test.mjs`、`tests/rc4-persona.test.mjs`） |
| 生产构建 | `npm run build` (`tsc --noEmit && vite build`) | 通过（`dist/` 构建耗时 3.00s） |
| RC4 综合浏览器验证 | `node tests/e2e-rc4.mjs` (`5174`) | `E2E_RC4_PASSED`（`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: 0`），10 项截图/预览已写入 `web/evidence/clair/rc4/`（`01`–`10`） |
| LangCore 动态渲染回归 | `node tests/e2e-langcore.mjs` (`5174`) | `E2E_LANGCORE_PASSED`（`xiaozRequests: 104`、`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: 0`） |
| RC2 二次复验回归 | `node tests/e2e-rc2-reverify.mjs` (`5174`) | `E2E_RC2_REVERIFY_PASSED`（`personaHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: 0`） |
| Clair 全流程回归 | `node tests/e2e-clair.mjs` (`5174`) | `E2E_CLAIR_PASSED`（8 + 5 截图 + 启动录屏，`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: []`） |

`web/evidence/clair/rc4/` 关键验收截图：
- `01-workbench-fullbody-1920.png` / `02-workbench-fullbody-1366.png`（工作台全身立绘、拖动/缩放/复位与视口重算）
- `03-immersive-halfbody-default-1920.png` / `04-immersive-halfbody-1366.png` / `05-immersive-fullbody-toggle-1920.png`（沉浸课堂旧偏好覆盖迁移后默认半身、全身切换与状态保留）
- `06-paper-reading-avatar-1280x820.png`（阅读收起头像、消息头像与引用无遮挡）
- `07-narrow-900x620-workbench.png` / `08-narrow-900x620-immersive.png`（900×620 窄屏自适应头像、顶栏与输入/引用无遮挡）
- `09-research-hidden-dark-1366.png`（纯研究隐藏、深海夜色主题与减少动效偏好恢复）
- `10-brand-icon-preview.png`（实测解码 `parallax.ico` 全部 7 尺寸及 `parallax.png` 在纯白/澄明浅/深海暗/Win11 明暗任务栏与 4x 放大下的清晰度预览）

### 4. 待 Codex 接管的桌面集成与发布事项

1. **构建链路接入 `writeBrandIcons`**：在 `desktop/build.mjs` 构建阶段调用 `import { writeBrandIcons } from '../web/brand-icon.mjs'`（`await writeBrandIcons(outDir)`），直接生成 `parallax.ico` 与 `parallax.png` 至桌面 renderer 及打包资源目录（替代仅单分辨率画布转 `parallax.png` 的旧逻辑，并移除 `main.ts` 退路对 `xiaoz-icon.png` 的软件图标引用）。
2. **Windows 原生图标封装**：将 `parallax.ico` 应用至 Electron `BrowserWindow` / `Tray`、Windows 主 `.exe` 资源、桌面/开始菜单快捷方式以及安装包（NSIS / Electron-Builder / 安装与卸载程序图标）。
3. **测试、实包构建与发布**：更新桌面端若存在依赖旧 `近景`/`远景` 按钮文案的检查脚本（改为 `半身` / `全身`），完成实包构建、Windows 实机桌面端复验与 GitHub Release 发布。

---

## RC2 二次复验（2026-12-15）

> **状态说明**：已完成与 Codex A 两方联调所需的全部 `web/` 前端改动及 **浏览器 / DemoHost 自动化与视觉复验**；**Windows 桌面实包构建与实包端到端验收（`npm run build:rc2`、`node checks/desktop.test.mjs --workbench --rc2`、真实项目新建对话及 `Q06-09` / `S4C` 实包链路）** 待 Codex A 接入本版 `web/` 后执行。

### 1. 本轮解决的核心问题（仅修改 `web/`）

| 编号 / 主题 | 修改文件 (`web/`) | 实现与行为说明 |
| :--- | :--- | :--- |
| **`RC2-BUG-01` 项目内新建对话继承当前空间** | `src/state/workbenchStore.ts`、`src/components/Sidebar.tsx`、`src/host/demoHost.ts` | 1）顶部主按钮 `.px-sidebar__new`（`+ 新对话`）调用 `startNewConversation(targetScope?)` 默认继承当前激活 `scope`（`{ kind, id }`，并从 `spaces` 反查重命名后的最新显示名称），不再硬编码跳回 `{ kind: 'free' }`；<br>2）`自由对话` 行常驻 `+`（`[aria-label="新建自由对话"]`）可随时直接新建自由对话；每个空间行（项目 / 领域 / 课程）提供行内 `+`（`[aria-label="在 <空间名> 新建对话"]`）；<br>3）新建/切换会话前重置 `draftText` / `localNotes` / `privateSources` 等对话隔离状态并自动消费宿主项目共享资料，撤销授权 `revokeSource` 即刻在项目会话内隐藏。 |
| **`RC2-BUG-05` 小Z 悬浮防遮挡** | `src/components/XiaoZCompanion.tsx`、`src/theme/workbench.css` | 1）分栏打开且存在回复（`turns.length > 0`）时，将 `XiaoZCompanion` 悬浮最小聊天栏宽度阈值提高至 `720px`——在 `1280×820` 收起侧栏（聊天栏约 `630px`）自动收敛至底栏，使最右侧 `回到原文` 引用胶囊与 `.px-composer` 无需滚动或手动隐藏小Z即可直接点击；<br>2）宽屏（如 `1920×1080` 分栏，聊天栏 `>720px`）保留 LangCore 悬浮伴读，同时为 `.px-chat-pane[data-xiaoz-floating="true"]:not(.px-chat-pane--home) .px-chat-scroll` 预留右侧安全留白（`padding-right: 184px; padding-bottom: 140px`），避免右侧引用胶囊落在小Z后方。 |
| **学生自主节奏与辩证留白** | `src/state/workbenchStore.ts`、`src/components/Composer.tsx`、`src/components/DialecticaPanel.tsx` | 1）前端接入 `Turn.intent`（`'direct' \| 'explore' \| 'review' \| 'unspecified'`）与 `Turn.ownReasoning`（`'not_shared' \| 'shared'`）；`discuss` 弹窗（「讨论方式」）新增 5 档轻量**快捷节奏**（`自动` / `只给线索` / `直接讲` / `听我说完再评` / `质疑我的观点`），并在输入栏上下文区展示可一键清除的轻量标签；<br>2）`DialecticaPanel` 悬置文案调整为 `保留异议 / 暂存分歧`（保留既有输入框 placeholder 与 `checks/desktop/workbench.mjs` 兼容定位器）；授权拒绝或网络异常提示语明确区分为程序流程状态而非能力判定。 |
| **`verification: 'failed'` 中性呈示** | `contracts/v03.ts` 对接：`src/components/RoadmapPanel.tsx`、`src/components/ConversationPanel.tsx`、`src/host/demoHost.ts` | 当 `AbilityRecord.verification === 'failed'` 时，**严禁**渲染为 `证据不足` 或判为未掌握：认知档案卡片（`[data-verification="failed"]`）与评估报告区统一显示中性标签 `评估待核`、平静说明程序引文核对未通过原因、保留 `学生原答` 文本并提供一键 `重新评估` 按钮（不覆盖既有 `supported` 有效证据）。 |

### 2. 新增 / 调整定位器与测试交互契约（兼容 `checks/desktop/workbench.mjs`）

- **保留未变**：`修订后的陈述…`、`改判依据或新反例`、`[data-testid="dialectica-original-claim"]`、`.px-sidebar__new`、`.px-composer textarea`、`.px-composer button[type="submit"]`、`#px-sentence-picker`、`[aria-label="帮助深度上限"]` 等桌面验收脚本选择器全部保持原样。
- **新增可用选择器**：`[aria-label="新建自由对话"]`、`[aria-label="在 <空间名> 新建对话"]`、`.px-mode-popover` 内 `快捷节奏` 按钮组、`article[data-verification="failed"]`（内含 `评估待核` 与 `重新评估` 按钮）、`保留异议 / 暂存分歧`。

### 3. 浏览器 / DemoHost 复验记录（本轮实时运行，有别于桌面实包验收）

| 检查项 | 运行命令 | 结果与产物 |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `npm run typecheck` (`tsc --noEmit`) | 通过（0 错误） |
| 单元测试全集 | `npm test` (`node --test tests/*.test.mjs`) | **36/36 通过**（含新增 `tests/rc2-reverify.test.mjs` 3 项，覆盖项目继承、意图/推理透传、`verification=failed` 中性档案） |
| 生产构建 + ESM Bundle 校验 | `npm run build` + `npx esbuild src/mount.tsx --bundle ...` | 通过（`vite build` 生成 `dist/`，临时 `esbuild-check.*` 已清理） |
| Playwright 复验专项 (`5174`) | `node tests/e2e-rc2-reverify.mjs` | 通过（`personaHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: 0`）；4 张实测截图已保存并人工/视觉核查：<br>- `web/evidence/clair/rc2-reverify/01-project-new-conv-after-rename.png`<br>- `web/evidence/clair/rc2-reverify/02-1280x820-collapsed-citations-clear.png`<br>- `web/evidence/clair/rc2-reverify/03-1920x1080-floating-gutter-clear.png`<br>- `web/evidence/clair/rc2-reverify/04-student-agency-and-verify-failed.png` |
| Clair 全流程回归 (`5174`) | `node tests/e2e-clair.mjs` | 通过（C5 无需改动，`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: []`） |
| LangCore 动态模型渲染 (`5174`) | `node tests/e2e-langcore.mjs` | 通过（`xiaozRequests: 104`、`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: 0`） |

> **尚未在本环境完成（留待 Codex A 桌面实包集成）**：Windows Electron 实包打包（`npm run build:rc2`）、桌面真宿主验收（`node checks/desktop.test.mjs --workbench --rc2`）及真实大模型闭环 `Q06-09` / `S4C`。

---

> **第二轮联调更新（2026-12-15）**：已完整接通 Codex A & B 交付的 `contracts/rc2.ts` / `v02.ts` / `v05.ts` 真实宿主接口，修复桌面重启 5 项恢复失败、窄窗/小屏下悬浮小Z 遮挡与交互布局问题，并**彻底修复 `web/src/theme/live2dBridge.ts` 重复拼接 `assets/personas/zhipu_xiaoz/` 导致 LangCore 动态模型 404 静默降级为静态图的根因**；当前**浏览器/Demo 宿主全部单测与 Playwright WebGL2 动态模型实测通过**，等待 Codex A 执行实包打包与桌面端复验（严格区分两类验收结果）。

---

## 一、第二轮（Round 2）宿主集成与问题修复总览

### 1. 已接通的 `RC2Host` / `v02` / `v05` 接口清单

| 领域 | 接入接口 (`contracts/*`) | 前端模块 | 实现要点 |
| :--- | :--- | :--- | :--- |
| **工作区持久化（5 项重启恢复）** | `host.loadWorkspace`、`host.saveWorkspace`、`host.onBeforeClose` | `web/src/state/workbenchStore.ts`、`web/src/mount.tsx`、`web/src/components/TopBar.tsx` | 修复 `pageView`/`readPage` 页码恢复、`draftText`、`helpCeiling`、`localNotes`、`dialecticaItems`（含 `originalClaim` 与 `revisions`）、`readerHighlights`、`readingBookmark`/`returnBookmark`、`openTabs`、`pageByDoc`/`scrollByDocPage`、`selectedCompareSources`、`workspaceTab` 全量落盘与静默回填；**绝不使用 `localStorage`、示例数据或自动写记忆伪造持久化** |
| **水化与关闭竞态保护** | `loadWorkspace` + `saveWorkspace` + `onBeforeClose` | `workbenchStore.ts`、`mount.tsx` | 1）`openGeneration` 序号防止慢速 `loadWorkspace` 晚到覆盖当前对话；2）在 `loadWorkspace` 完成并设好 `workspaceHydratedId` 之前禁止空状态写回；3）切换对话前按**原 `conversationId`** 立即冲洗挂起修改；4）`mount.tsx` 在 `<StrictMode>` 外注册单次 `host.onBeforeClose(() => flushWorkspaceSave(undefined, { throwOnError: true }))` 并于卸载时注销；5）保存失败保持 `workspaceSaveStatus === 'error'`、保留未落盘脏键并在顶栏显示「保存失败 · 重试」 |
| **空间管理（Stable ID）** | `host.listSpaces`、`host.changeSpace` | `workbenchStore.ts`、`Sidebar.tsx`、`TopBar.tsx` | 展示自由对话与激活空间，支持创建（`create`）、内联重命名（`rename`）、归档（`archive`）与已归档折叠恢复（`restore`）；严格使用 `{ kind, id }` 导航并从 `spaces` 反查显示名，绝不按名称猜 ID |
| **项目库授权、撤销与核验** | `importSources(id, mode, 'project')`、`DocumentInfo.grant`、`host.revokeSource`、`paperCard(..., 'verify')` | `LibraryPanel.tsx`、`workbenchStore.ts` | 项目空间提供「仅当前对话 / 授权给本项目」开关；卡片展示 `项目共享` / `仅本对话` 标记与 `撤销授权` 按钮（撤销后同步清理 `libraryDocs`/`boundSources`/`openTabs`/`compare`/失效 `source`/`selectedAnchor`/`searchResult`/`activePaperCard`）；为卡片与 `deep` 阶段文献提供 `核验`/`核验论文卡`（区分 `deep` 与 `verified` 并自动刷新 `library`） |
| **全文检索（Ctrl+F）** | `host.findInSource` | `PaperReader.tsx` | `Ctrl+F`「搜索全文」优先调用 `host.findInSource`，支持「上一处 / 下一处全文命中」通过 `jumpToCitation` 跳转（自动保存 `returnBookmark` 便于一键返回原阅读页），并明示 `unavailablePages`（`第 X 页无法读取`）；无 `findInSource` 时回退逐页 `readPage` 扫描 |
| **模型与密钥安全配置** | `host.getModelSettings`、`host.saveModelSettings` | `ModelSettingsModal.tsx`、`TopBar.tsx`、`App.tsx` | 顶栏模型徽标（宽屏 `>1440px`）及「外观与偏好 → 模型配置」（全尺寸可用）打开配置弹窗；仅显示 `hasKey` 布尔提示，绝不在组件状态之外保存或回显明文 `apiKey`；同 `baseUrl` 下留空保留原密钥，变更 `baseUrl` 且未填新密钥时弹出警告；保存后清空临时输入并刷新 `getModelInfo` |
| **回合 `sources` 与权限/评估/记忆语义** | `Turn.sources`、`accessLabels`、`MemoryKind: 'episode'`、`revisionReason` | `Composer.tsx`、`TopBar.tsx`、`ImmersiveStage.tsx`、`MemoryPanel.tsx`、`ConversationPanel.tsx` | 1）默认提问不显式选对比文献时不传 `Turn.sources`；仅当用户在「讨论方式」开启「本轮不自动检索资料」时传 `sources: []`；2）`TopBar` 与 `ImmersiveStage` 接入 `contracts/rc2.ts` 的 `accessLabels`；3）`MemoryPanel` 支持 `学习历程` (`kind: 'episode'`，不附带 `taskId`) 与 `改判理由` (`revisionReason`) 填写及展示；4）独立评估表单明确「补充说明（选填，无需手填老师已给提示）」，并区分空白 `completed` 与 `cancelled`/`failed` |

### 2. 小Z 遮挡修复、窄屏布局与 Windows Mica 协调

- **自动停靠防遮挡（`XiaoZCompanion.tsx` + `App.tsx`）**：
  - 当 `window.innerWidth <= 1180 || window.innerHeight <= 680`，或分栏工作区开启且讨论栏宽度 `< 500px`（`ResizeObserver` 实时监测 `.px-chat-pane`）时，自动将悬浮小Z 停靠回侧栏头像位（不覆盖用户手动设定的 `hidden` 偏好）。
  - 在 `900×620` 与 `1093×614` 实测中，`.px-selection-bar` 的「高亮」「摘录笔记」、分页器「上一页/下一页」、底部输入框与发送按钮经 `document.elementFromPoint` 验证 100% 未被遮挡。
- **宽屏底部回复留白（`workbench.css`）**：
  - 当悬浮小Z 激活时为 `.px-chat-pane[data-xiaoz-floating="true"] .px-chat-scroll` 增设 `padding-bottom: 220px`，保证滚动到底部后最新 AI 回复不被人物遮挡。
- **Windows 11 Mica 壳层适配（`App.tsx` + `workbench.css`）**：
  - 检测到桌面宿主对象 `'parallax' in window` 时为 `<html>` 设置 `data-desktop-host="true"`，使 `html`/`body`/`#root` 背景透明、`.px-shell` 保持轻透（`rgba(244, 249, 251, 0.72)` / 暗色 `rgba(14, 22, 29, 0.74)`），同时 `.px-main-island` 与阅读纸面严格维持实色不透明（非桌面浏览器预览不受影响）。

### 3. LangCore 动态模型路径根因修复

- **根因（`web/src/theme/live2dBridge.ts`）**：`resolveModelAsset(directory, path, base = directory)` 原先用 `new URL(base, packageURL)` 解析默认相对参数 `base = './assets/personas/zhipu_xiaoz/'`，导致 `langcore/rig.json`、`langcore/pack.json` 与贴图路径重复拼接了两次 `assets/personas/zhipu_xiaoz/`，引发 404 并静默降级为静态 `sprite`。
- **根因修复**：
  - `resolveModelAsset(directory, path, base?, originHref?)`：以 `document.baseURI` / `location.href` 为基准规范化带末尾 `/` 的 `packageURL`（拒绝越界、查询串、锚点、反斜杠、`%2f`/`%5c` 与同级前缀绕过如 `zhipu_xiaoz_evil/`）；当 `base === undefined || base === directory` 时直接使用 `packageURL`，同时校验显式 `base` 同样不得逃逸出 `packageURL`。兼容 `./`、`/`、有无末尾斜杠及 `parallax://app/index.html`、子路径页面等基准。
  - `LangCoreAvatarEngine.tsx`：舞台容器探测补充 `.vn-stage` 回退，确保工作台悬浮与沉浸课堂均可正常挂载视线追踪。
- **行为与降级边界**：工作台悬浮伴读（`.px-xiaoz-float`）与沉浸课堂（`.vn-stage__cast`）非紧凑模式下均稳定进入 `data-rig="langcore"` 并渲染可见 WebGL2 `<canvas class="lesson-avatar__inochi">`，保持连续帧变化（呼吸、眨眼、视线、表情与指板/说话动作）及近景/全身（`data-closeup`）切换；仅在资源真实加载或 WebGL 初始化失败时才降级为 `data-rig="sprite"`。

---

## 二、入口边界（保持不变）

- **唯一改动目录**：`D:\Parallax\web\`（未修改 `dist/`、`artifacts/`、`contracts/`、`desktop/`、`runtime/`、`services/`、`checks/`、`pedagogy/`、`intelligence/` 或根构建脚本，未触碰 5173 端口）。
- **生产宿主挂载入口**：`web/src/mount.tsx`（导出 `mountWorkbench` 与 `mountWorkbenchWithOptions`，无任何 `demoHost` 回退）。
- **显式演示入口**：`web/src/main.tsx`（仅用于独立浏览器预览与 UI 回归，绑定 `web/src/host/demoHost.ts`）。

### 3. LangCore 动态模型路径根因修复

- **根因（`web/src/theme/live2dBridge.ts`）**：`resolveModelAsset(directory, path, base = directory)` 原先用 `new URL(base, packageURL)` 解析默认相对参数 `base = './assets/personas/zhipu_xiaoz/'`，导致 `langcore/rig.json`、`langcore/pack.json` 与贴图路径重复拼接了两次 `assets/personas/zhipu_xiaoz/`，引发 404 并静默降级为静态 `sprite`。
- **根因修复**：
  - `resolveModelAsset(directory, path, base?, originHref?)`：以 `document.baseURI` / `location.href` 为基准规范化带末尾 `/` 的 `packageURL`（拒绝越界、查询串、锚点、反斜杠、`%2f`/`%5c` 与同级前缀绕过如 `zhipu_xiaoz_evil/`）；当 `base === undefined || base === directory` 时直接使用 `packageURL`，同时校验显式 `base` 同样不得逃逸出 `packageURL`。兼容 `./`、`/`、有无末尾斜杠及 `parallax://app/index.html`、子路径页面等基准。
  - `LangCoreAvatarEngine.tsx`：舞台容器探测补充 `.vn-stage` 回退，确保工作台悬浮与沉浸课堂均可正常挂载视线追踪。
- **行为与降级边界**：工作台悬浮伴读（`.px-xiaoz-float`）与沉浸课堂（`.vn-stage__cast`）非紧凑模式下均稳定进入 `data-rig="langcore"` 并渲染可见 WebGL2 `<canvas class="lesson-avatar__inochi">`，保持连续帧变化（呼吸、眨眼、视线、表情与指板/说话动作）及近景/全身（`data-closeup`）切换；仅在资源真实加载或 WebGL 初始化失败时才降级为 `data-rig="sprite"`。

---

## 三、最新验证结果（严格区分浏览器模拟测试与桌面实包验收）

### A. 已完成并通过的前端与 DemoHost 模拟验证（`D:\Parallax\web\`）

1. **类型检查**：`npm run typecheck` → **通过（0 错误）**。
2. **单元与状态机集成测试**：`npm test`（`node --test tests/*.test.mjs`）→ **33 / 33 全部通过**：
   - 原 v0.1–v0.5（15 项）与 Round 1 `tests/rc2-clair.test.mjs`（3 项）；
   - Round 2 `tests/rc2-integration.test.mjs`（6 项：全新 `createWorkbenchStore` 实例 5 项重启恢复、慢速 `loadWorkspace` 防覆盖与切会话按原 ID 冲洗、保存失败状态保留与重试、空间 CRUD 稳定 ID、项目库 `grant: 'project'` 隔离/`verify`/`revokeSource`、全文检索/模型配置/`Turn.sources` 省略与 `[]`/`episode`/`revisionReason`）；
   - LangCore 回归保护 `tests/langcore-avatar.test.mjs`（9 项：`resolveModelAsset` 多 origin 与无双拼校验、9 类路径逃逸安全校验、`character.json` 与 `rig.json` 全部 50 个真实磁盘资源存在性验证、`LangCoreClassroomDriver` + `Live2DPhysicsEngine` 呼吸/眨眼/视线/表情/指板动作/说话口型/近景远景参数变化）。
3. **Vite 生产构建**：`npm run build`（`tsc --noEmit && vite build`）→ **通过**。
4. **esbuild 桌面打包兼容验证**（与 `desktop/build.mjs` 参数一致）：
   ```powershell
   npx esbuild src/mount.tsx --bundle --format=esm --jsx=automatic --loader:.svg=dataurl --loader:.png=dataurl --loader:.wav=dataurl --loader:.woff=file --loader:.woff2=file --loader:.ttf=file --outfile=dist/esbuild-check.js
   ```
   → **通过**（随后已清理临时 `dist/esbuild-check.*` 与字体产物）。
5. **Playwright LangCore 动态模型专题实测（端口 `127.0.0.1:5174`，Edge Headless + SwiftShader WebGL2）**：
   ```powershell
   node tests/e2e-langcore.mjs
   ```
   → **`E2E_LANGCORE_PASSED`（`xiaozRequests: 104`、`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: 0`）**。逐项验证工作台伴读与沉浸课堂均为 `data-rig="langcore"`、存在可见非空 WebGL2 `<canvas>`、`.lesson-avatar__image` 为 `0`、呼吸/眨眼/鼠标视线/提问动作连续帧像素缓冲确有变化、近景/远景镜头切换前后像素缓冲不同、且独立中断 `rig.json` 时诚实降级为 `data-rig="sprite"`。生成并人工检查以下截图（`web/evidence/clair/round2/`）：
   - `round2/06-langcore-workbench-live.png`：工作台动态 LangCore 悬浮小Z
   - `round2/07-langcore-immersive-full.png`：沉浸课堂全身动态 LangCore 小Z
   - `round2/08-langcore-immersive-closeup.png`：沉浸课堂近景切换后的动态 LangCore 小Z
6. **Playwright 综合视觉与命中回归（独立端口 `127.0.0.1:5174`，Edge Headless + SwiftShader WebGL2）**：
   ```powershell
   node tests/e2e-clair.mjs
   ```
   → **`E2E_CLAIR_PASSED`：`xiaozHttpErrors: 0`、`pageErrors: 0`、`consoleErrors: []`**（并在工作台与沉浸课堂均新增 `data-rig="langcore"` 与无 `zhipu_xiaoz` HTTP 错误断言）。生成 `web/evidence/clair/` 原 8 张基础截图与 `00-startup-animation.webm`，以及第二轮布局/功能截图（`web/evidence/clair/round2/`，已逐张人工读图核对）：
   - `round2/01-900x620-selection-clear.png`：`900×620` 小窗自动停靠小Z，`elementFromPoint` 实测 `.px-selection-bar`「高亮」「摘录笔记」、上下翻页、输入框与发送均零遮挡
   - `round2/02-1093x614-split-clear.png`：`1093×614` 笔记本缩放视口分栏阅读与讨论零遮挡
   - `round2/03-spaces-library-verify.png`：空间管理栏 + 项目库「授权给本项目 / 项目共享」标记 + 「核验 / 撤销授权」流程
   - `round2/04-model-settings-modal.png`：模型配置弹窗（显示本机已存密钥状态、不回显明文、变更 URL 时提示需新密钥）
   - `round2/05-restart-restored-1280x820.png`：`1280×820` 桌面常用尺寸下第 3 页原文、选区、介入深度 `只给线索`、草稿 `明天先核对排队时间` 与无重叠滚动区

### B. 尚待 Codex A 执行的桌面端实包集成与验收（本轮未运行 Electron 实包）

请 Codex A 在仓库根目录执行以下指令完成最终桌面实包编译与真进程重启验收：
```powershell
npm run build:rc2
node checks/desktop.test.mjs --workbench --rc2
```

### 3. LangCore 动态模型路径根因修复

- **根因（`web/src/theme/live2dBridge.ts`）**：`resolveModelAsset(directory, path, base = directory)` 原先用 `new URL(base, packageURL)` 解析默认相对参数 `base = './assets/personas/zhipu_xiaoz/'`，导致 `langcore/rig.json`、`langcore/pack.json` 与贴图路径重复拼接了两次 `assets/personas/zhipu_xiaoz/`，引发 404 并静默降级为静态 `sprite`。
- **根因修复**：
  - `resolveModelAsset(directory, path, base?, originHref?)`：以 `document.baseURI` / `location.href` 为基准规范化带末尾 `/` 的 `packageURL`（拒绝越界、查询串、锚点、反斜杠、`%2f`/`%5c` 与同级前缀绕过如 `zhipu_xiaoz_evil/`）；当 `base === undefined || base === directory` 时直接使用 `packageURL`，同时校验显式 `base` 同样不得逃逸出 `packageURL`。兼容 `./`、`/`、有无末尾斜杠及 `parallax://app/index.html`、子路径页面等基准。
  - `LangCoreAvatarEngine.tsx`：舞台容器探测补充 `.vn-stage` 回退，确保工作台悬浮与沉浸课堂均可正常挂载视线追踪。
- **行为与降级边界**：工作台悬浮伴读（`.px-xiaoz-float`）与沉浸课堂（`.vn-stage__cast`）非紧凑模式下均稳定进入 `data-rig="langcore"` 并渲染可见 WebGL2 `<canvas class="lesson-avatar__inochi">`，保持连续帧变化（呼吸、眨眼、视线、表情与指板/说话动作）及近景/全身（`data-closeup`）切换；仅在资源真实加载或 WebGL 初始化失败时才降级为 `data-rig="sprite"`。

---

## 四、给 Codex A 的桌面回归选择器与文案变更对照

已验证本轮改动仍完全兼容 `checks/desktop/workbench.mjs` 所需定位器：
`.px-sidebar__new`、`.px-composer button[title="打开资料"]`、`.px-composer textarea`、`.px-composer button[type="submit"]`、`[aria-label="上一页"]`、`[aria-label="下一页"]`、`.px-pager__input`、`#px-sentence-picker`、`.px-selection-bar`（「高亮」「摘录笔记」「已记入手稿」）、`[data-turn-status="completed"]`、`.px-chalkboard`、`[data-testid="dialectica-original-claim"]`、`.px-dia-card--ai`、「记录认识修订」、`input[placeholder=修订后的陈述…]`、`input[placeholder=改判依据或新反例]`、「保存修订（保留原命题）」、「返回阅读位置」、「沉浸课堂」、`[aria-label="沉浸式课堂"]`、「专注工作台」、「讨论方式」、`[aria-label="帮助深度上限"]`、`[data-brand-dock]`。

（其余 Round-1 文案对照参考：）

| 旧文案 / 定位 | RC2 新文案 | 推荐稳定定位器 |
| :--- | :--- | :--- |
| `新建自由对话` | `新对话` | `button.px-sidebar__new` |
| `从宿主打开资料…` | `打开本地资料…` / `打开资料` | `button:has-text("打开资料")` 或 `button:has-text("打开本地资料")` |
| `提问 (ask)` / `辨析 compare` | 隐藏于 `讨论方式` 弹窗：`提问` / `辨析` / `交给小Z` | `button:has-text("讨论方式")` → `.px-mode-popover` |
| `L0 仅倾听` … `L5 委托交付` | `仅倾听` / `只做澄清` / `追问条件` / `只给线索` / `一起推导` / `委托交付` | `select[aria-label="帮助深度上限"]`（`value` 仍为 `"0"`–`"5"` / `"auto"`） |
| `外观与演示控制` | `外观与偏好`（弹窗 `aria-label="外观设置面板"`） | `getByRole('button', { name: '外观与偏好' })` |
| `浅雾白` / `曜石夜蓝` | `澄明浅色` / `深海夜色` | `.px-popover` 内按钮文本 |
| 6 条固定关键句按钮 `.px-quick-sentence-btn` | 段落快选下拉框 `#px-sentence-picker`（及正文划选） | `#px-sentence-picker`（`aria-label="选择本页关键句"`）与 `.px-selection-bar` |
| `查看白板 · #blockId` | `查看白板` | `.px-cite-btn:has-text("查看白板")` |
| `完全隔离 (isolated)` 等带括号枚举 | `完全隔离` / `仅当前对话` / `指定对话` / `已授权全局` | `[data-testid="memory-range-badge"]` 与按钮前缀 `完全隔离` |
| `基于此条改判（Aufheben）` | `基于此条改判` | `[data-memory-status="current"] button:has-text("基于此条改判")` |

### 3. LangCore 动态模型路径根因修复

- **根因（`web/src/theme/live2dBridge.ts`）**：`resolveModelAsset(directory, path, base = directory)` 原先用 `new URL(base, packageURL)` 解析默认相对参数 `base = './assets/personas/zhipu_xiaoz/'`，导致 `langcore/rig.json`、`langcore/pack.json` 与贴图路径重复拼接了两次 `assets/personas/zhipu_xiaoz/`，引发 404 并静默降级为静态 `sprite`。
- **根因修复**：
  - `resolveModelAsset(directory, path, base?, originHref?)`：以 `document.baseURI` / `location.href` 为基准规范化带末尾 `/` 的 `packageURL`（拒绝越界、查询串、锚点、反斜杠、`%2f`/`%5c` 与同级前缀绕过如 `zhipu_xiaoz_evil/`）；当 `base === undefined || base === directory` 时直接使用 `packageURL`，同时校验显式 `base` 同样不得逃逸出 `packageURL`。兼容 `./`、`/`、有无末尾斜杠及 `parallax://app/index.html`、子路径页面等基准。
  - `LangCoreAvatarEngine.tsx`：舞台容器探测补充 `.vn-stage` 回退，确保工作台悬浮与沉浸课堂均可正常挂载视线追踪。
- **行为与降级边界**：工作台悬浮伴读（`.px-xiaoz-float`）与沉浸课堂（`.vn-stage__cast`）非紧凑模式下均稳定进入 `data-rig="langcore"` 并渲染可见 WebGL2 `<canvas class="lesson-avatar__inochi">`，保持连续帧变化（呼吸、眨眼、视线、表情与指板/说话动作）及近景/全身（`data-closeup`）切换；仅在资源真实加载或 WebGL 初始化失败时才降级为 `data-rig="sprite"`。

---

## 五、品牌素材与源码对应清单

| 生产静态资产 (`web/public/brand/`) | 来源 (`team/visual/clair/`) | 用途 |
| :--- | :--- | :--- |
| `B.svg` | `B.svg` | Favicon、收起侧栏顶栏图标、关于弹窗、减少动态时加载图标 |
| `B-horizontal.svg` | `B-horizontal.svg` | 展开侧栏顶部横向品牌标志 |
| `B-signature.svg` | `B-signature.svg` | 居中新对话首页竖排组合标志 |
| `full.wav` / `short.wav` / `done.wav` | 同名文件 | 首开、日常启动、后台研究任务完成音（48 kHz 单声道） |

- 运行时模块与核心组件：
  - `web/src/brand/brandData.ts`、`motionMark.ts`、`soundEngine.ts`
  - `web/src/components/BrandSplash.tsx`、`BrandSpinner.tsx`、`XiaoZCompanion.tsx`、`ModelSettingsModal.tsx`
  - `web/src/state/preferences.ts`、`web/src/state/workbenchStore.ts`

---

## 六、已解决与保留的可选系统增强项

- **已在本轮完成对接**：空间创建/重命名/归档/恢复（`listSpaces`/`changeSpace`）、工作区 5 项及阅读/手稿/辨析跨重启恢复（`loadWorkspace`/`saveWorkspace`/`onBeforeClose`）、项目库共享与撤销/核验（`importSources(..., 'project')`/`revokeSource`/`paperCard('verify')`）、索引级全文查找（`findInSource`）、模型配置安全交互（`getModelSettings`/`saveModelSettings`）、Windows Mica 桌面宿主透明壳层协调（`data-desktop-host="true"`）。
- **可选后续原生打磨**：主 window/托盘 B 版 `.ico` 原生图标、研究任务完成时的 OS 原生托盘通知与免重播开场动效唤醒信号。
