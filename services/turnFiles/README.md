# 本轮路径和绑定工作区

宿主只给 `openTurnFiles(turn.text, signal, { protectedRoots: [dataDir], workspace })` 的首参传本轮用户原话。不要拼入上下文、文件、网页或工具输出。可选的 `workspace` 必须来自宿主已核实的目录授权。只读模式由宿主关闭写工具；覆盖已有文件须经宿主逐次确认，回调接收实际绝对路径。取消或撤权时中止本轮 signal。

- 指定单文件只开放该文件；唯一目录可用 `.`、子目录和相对文件名；多个临时目录用绝对路径。若已绑定工作区，相对路径总是以它为准，其他本轮路径用绝对路径。路径和自然语言边界不清时，用双引号框住完整路径。`resolvePath` 核实目标存在、类型、权限和链接；不向单文件的父目录扩权。
- `list` 只列一层，按文件名子串或 `*.pdf` 过滤，每页最多 200 项。`readText` 读取最多 16 MiB 的 UTF-8 文本，每页最多 32,000 个 UTF-16 单元。两者都用返回的 `nextOffset` 续读。`readBinary` 只给 PDF 和图片解析器提供限长字节。
- 临时写入只允许已有文件夹内的 TXT 或 Markdown。沿用 [Workspace](../workspace/index.ts) 的同目录临时文件与硬链接发布方式（新建需 NTFS 等支持硬链接的文件系统）；已确认覆盖在发布前复查文件版本，再用重命名替换。文件名和文本中常见凭证格式会被拦截，不对图片或 PDF 正文做凭证识别。

## 工作区内的保存与撤销

[普通保存](../../runtime/lookupTools.ts)和[文件工具](../../runtime/fileTools.ts)对绑定工作区的改动统一经[文件历史](../fileJournal/index.ts)落盘。已绑定时可处理 Python、TeX、CSV、JSON、Markdown 等 UTF-8 文本（16 MiB 以内），定点编辑要求原文唯一匹配。可创建一级子目录，移动或回收单个文件（128 MiB 以内）。移动保留扩展名，不能覆盖目标。覆盖、编辑、移动、回收和对话中发起的撤销需逐次确认。

历史按真实目录隔离，原件保存在应用数据目录的 `file-journal.sqlite`，对话中的历史清单只返回元数据。撤销时重新核实当前文件；不会覆盖同名新文件或内容已变化的文件，只能撤销空文件夹。回收不是系统回收站。其他编辑器、终端和 Python 的改动不经过这份历史。

[ZCode 的确认设计](https://zcode.z.ai/cn/docs/safety-confirm) 提供了展示目标、单次批准和拒绝的参考。项目锁定的 [Pi](https://github.com/earendil-works/pi) 1.10.0（MIT）内置 ls 按工作目录列出隐藏项，write 可递归建目录并直接覆盖；这里只借鉴排序和限量输出，不接入通用文件与命令工具。

在仓库根运行 `node --test checks/turn-files.test.mjs checks/v2-files.test.mjs`，使用临时合成文件。
