# 工作区 · v0.2

宿主选定本机文件后调用 `Workspace.bind(conversationId, filePath)`。原件只读；更新时传入同一会话已有的第三个参数 `resourceId`，新建 revision，不改旧版。沿用 Classic `src/grounding/document_store.py` 的快照与页锚点思路，不接原课库。

- `dataDir/sources/<resourceId>.json` 保存首版标题、版本、所属会话和逐页文字。后续版本另存为 `<resourceId>.<revision>.json`。每次绑定 PDF 还保存同一目录下的 `<resourceId>.<revision>.pdf`，按需渲染页图。v0 只存文字的 PDF 仍可读，不用新版补画旧页。
- UTF-8 TXT、Markdown 以换页符（U+000C）分页，PDF 按物理页提取文字。`blocks` 仅返回有文字的页，保留真实页码。`pageView` 返回文字、PDF 页图及文字框，区分无文字层、空白与渲染失败。
- `selectRegion` 接收以页图左上角为原点的 0–1 比例框。文字按相交的 PDF 文字片段定位，取最长连续原文；纯图只记录位置，quote 为空，不做 OCR 或内容识别。空白框不可引用。

`readPage` 保留 v0 按资料 ID、版本和页码读取文字的入口。宿主在把选区交给模型或展示来源前，用 `verify` 核对会话、逐字引文和选框；只在写入获准后调用 `saveNote`。手稿保存在 `dataDir/视差手稿/草稿/会话-…`，返回相对 dataDir 的路径。Markdown 文件头记录作者、时间、会话、回合及所附来源，使用同目录硬链接原子发布，要求支持硬链接的文件系统（如 NTFS）。

沿用 [unpdf](https://github.com/unjs/unpdf) 3.1.0（MIT，内含 PDF.js），搭配 [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) 1.2.1（MIT）在本地生成 PNG。Windows x64 包需包含其原生依赖 `@napi-rs/canvas-win32-x64-msvc`。运行 `node --test checks/workspace.test.mjs` 在临时目录验证版本重开、框选、纯图、逐字引用与手稿边界。
