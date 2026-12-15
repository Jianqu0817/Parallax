# Classic 前端复用包

从 Classic 留下课堂里最难重写的部分：流式文本和动作按讲解节拍播放，公式完整显现，白板按事件翻页和更新，学生的连线不覆盖老师的连线。这些逻辑可脱离旧服务验证。React 公式组件和主题变量一并保留供前端接线；本目录不包含可启动的应用。

## 离线检查

在此目录用 Node 24 直接运行，不需要安装依赖、启动后端或配置 API Key：

```powershell
Set-Location D:\Parallax\reuse\classic-web
node --test web/tests/*.test.mjs
```

Node 24.22.3：5 份 Classic 原测试全部通过，共 23 项。覆盖切分与公式边界、键盘提交和输入法、对白框尺寸、白板事件重放与概念图共编、知识图布局和指针定位。测试不包含浏览器渲染。

## 来源

原目录：`D:\LearnHarness-Classic`。以当前工作树为准，基线 HEAD：`1d56d86c78f58f392c609859e4adc7244cfa4eee`。下列路径在两边相同。源工作树中，只有 `protocol.ts`、`memory.ts` 和 `tokens.css` 三个文件相对于基线有本地修改；没有复制未跟踪文件。

| 主体 | 文件（相对路径） | 复制方式 |
| --- | --- | --- |
| 课堂节拍、事件、示范课 | `web/src/components/classroom/BeatPlayer.ts`、`web/src/app/protocol.ts`、`web/src/app/paperLesson.json` | 节拍器和合成示范剧本原样。协议取已修改工作树，保留类型定义，剔除旧角色与场景目录常量。 |
| 输入、公式、对白框 | `web/src/app/shortcuts.ts`、`web/src/components/markdownMath.ts`、`web/src/components/classroom/dialogResize.ts` | 原样。快捷键在 TypeScript 中使用 React 事件类型，运行时逻辑不导入 React。 |
| Markdown 与公式渲染 | `web/src/components/MarkdownText.tsx`、`web/src/components/MarkdownRenderer.tsx` | 原样。两文件加 `markdownMath.ts` 构成独立组件；接入时由宿主提供 React、react-markdown、remark-gfm、remark-math、rehype-katex 和 KaTeX（含其 CSS）。 |
| 白板、共编、指针 | `web/src/whiteboard/boardState.ts`、`web/src/whiteboard/conceptBuilder.ts`、`web/src/theme/pointerGeometry.ts` | 原样。白板页、旧事件归一化、教师和学生关系隔离、坐标计算可单独接入。 |
| 知识图布局 | `web/src/dashboard/graphLayout.ts`、`web/src/dashboard/memory.ts` | 布局逻辑原样。记忆模型文件取已修改工作树，仅取布局需要的 `LearnerMemory` 类型声明及其相关类型，不含 API、演示画像或任何真实学习记录。 |
| 主题变量 | `web/src/theme/tokens.css` | 原样取已修改工作树。包含排版、间距、明暗主题和白板色板；未带字体文件或图片。 |
| 回归测试 | `web/tests/beat-player.test.mjs`、`web/tests/classroom-input.test.mjs`、`web/tests/concept-builder.test.mjs`、`web/tests/knowledge-graph.test.mjs`、`web/tests/pointer-overlay.test.mjs` | 原样；保留相对导入和示范剧本路径。 |

Classic 根目录与 Web 目录未见覆盖这些文件的明确许可证。当前复制供 Parallax 本机开发准备；公开仓库、分发或发布前，由项目负责人确认代码、样式及示范脚本引用的再分发权。示范剧本包含论文短引文，不含原文 PDF、真实用户数据；未复制角色图像、模型、运行时或第三方二进制。

## 接入路线

首选先用 `paperLesson.json` 驱动 Parallax 自己的课堂界面。让 `BeatPlayer` 输出当前讲解与动作，把示范课的动作交给 `boardState.ts`；接通公式渲染和输入后，用同一份剧本验证讲解、公式、白板是否同步。Classic 的事件协议和样式变量是参考，不作为 Parallax 新工程的固定接口。移植对白框持久化时，由 Parallax 选择自己的存储键，不必沿用 `lh.stage.dialogSize`。

以下旧组件不随包复制；路径相对 Classic 根目录：

| 旧入口 | 移植时的取舍 |
| --- | --- |
| `web/src/components/classroom/GalgameDialogBox.tsx`、`GalgameStageView.tsx`（同目录），以及 `web/src/app/classroomStore.ts` | 对白与舞台绑定旧状态、字幕、语音和角色；参照对白逐字播放与舞台交互，用 Parallax 状态接收节拍，不复制旧壳。 |
| `web/src/whiteboard/BlackboardStage.tsx`、`boardDiagrams.tsx`、`boardMarkup.tsx`、`BoardFigureZoom.tsx`（同目录） | 旧渲染层连接课堂状态、图表放大、代码沙盒和 PDF 阅读器。先消费已复制的白板状态；需要显示 SVG 或 Mermaid 时，再查阅源文件中对 SVG 清洗、Mermaid 渲染和元素定位的处理。 |
| `web/src/theme/PointerOverlay.tsx`、`web/src/dashboard/KnowledgeGraphCanvas.tsx` | 把现有定位和布局算法接到新界面；旧指针和角色联动、知识图画布手势可按界面需求再迁入。 |
| `web/src/app/SourceReader.tsx`、`web/src/components/classroom/StageReadingDesk.tsx`、`PdfVisionPane.tsx`（同目录）、`web/src/app/useClassroomSound.ts` | 阅读与语音依赖 Classic 的窗口桥接和 API；等 Parallax 原文及音频接口确定后，再复用交互。 |
