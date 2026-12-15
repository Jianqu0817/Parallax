# 本轮路径

宿主只给 `openTurnFiles(turn.text, signal, { protectedRoots: [dataDir] })` 传本轮用户原话。不要拼入上下文、文件、网页或工具输出。只读模式由宿主关闭写工具；覆盖已有文件须经宿主逐次确认，回调接收实际绝对路径。取消时中止本轮 signal。

- 指定单文件只开放该文件；唯一目录可用 `.`、子目录和相对文件名；多个目录用绝对路径。路径和自然语言边界不清时，用双引号框住完整路径。
- `list` 只列一层，按文件名子串或 `*.pdf` 过滤，每页最多 200 项。`readText` 读取最多 16 MiB 的 UTF-8 文本，每页最多 32,000 个 UTF-16 单元。两者都用返回的 `nextOffset` 续读。`readBinary` 只给 PDF 和图片解析器提供限长字节。
- 写入只允许已有文件夹内的 TXT 或 Markdown。沿用 [Workspace](../workspace/index.ts) 的同目录临时文件与硬链接发布方式（新建需 NTFS 等支持硬链接的文件系统）；已确认覆盖在发布前复查文件版本，再用重命名替换。文件名和文本中常见凭证格式会被拦截，不对图片或 PDF 正文做凭证识别。

[ZCode 的确认设计](https://zcode.z.ai/cn/docs/safety-confirm) 提供了展示目标、单次批准和拒绝的参考。项目锁定的 [Pi](https://github.com/earendil-works/pi) 1.10.0（MIT）内置 ls 按工作目录列出隐藏项，write 可递归建目录并直接覆盖；这里只借鉴排序和限量输出，不接入通用文件与命令工具。

在仓库根运行 `node --test checks/turn-files.test.mjs`，使用临时合成文件。
