# Parallax · 视差

> 深度不存在于任何一副单独的图景——它存在于二者无法重合的间隙之中。

Parallax 是一款本地优先的学习与研究工作台。你可以安静地读一篇论文，划出一句话请小Z解释，也可以先写下自己的判断，再让小Z找出最有力的反例。原文、笔记、分歧和改判过程留在同一个工作空间里。

**[下载 Windows x64 安装程序 · v1.3.0](https://github.com/Jianqu0817/Parallax/releases/download/v1.3.0/Parallax-1.3.0-win-x64-Setup.exe)**　·　[版本说明与工作区指南](docs/17-release-1.3.0.md)　·　[设计理念](docs/08-design-philosophy.md)

升级前先从系统托盘完全退出 Parallax，备份整个 `%LOCALAPPDATA%\Parallax` 或自定义数据目录。正式版沿用原工作区和模型配置，不会自动合并测试版的记录和设置。

## 1.3 新功能：把一个目录变成研究工作区

把论文文件夹的完整路径发给小Z，要求它将资料导入当前对话，打开两篇原文并排阅读。想持续跟进新稿，在 **设置 → 工作区** 绑定目录，按需开启自动同步。资料库默认折叠历史版本，展开即可对照旧稿。

配置支持图片的主模型后，开启 **设置 → 模型配置 → 按需查看 PDF 原图**，就能请小Z核对图表或放大公式。GLM-5.3-Flash 默认开启。相关页图或局部会发往当前模型；「仅使用选段」不发送图片。

[用两篇示例笔记和一份 CSV 复算延迟](docs/16-workspace-beta.md) · [工作区权限、运行命令与后台核查](docs/17-release-1.3.0.md)

## 用一篇论文开始

1. **先读。** 安装后从开始菜单打开 Parallax，选一份 PDF、Markdown 或 TXT。静读无需配置模型。扫描页可点「识别本页文字」，用 Windows 在本机识别，数字和公式请对照原图。
2. **按需提问。** 在「左下角设置 → 模型配置」填入自己的模型接口和密钥。选中原文，问「这里的服务时间包含排队吗？」点回答下方的引用，即可回到对应页。想保留自己推导的空间，在问题前加 `/L2 `。
3. **比较证据。** 在资料库选择两篇论文，问「它们报告的加速比可以直接排名吗？」小Z可以阅读文字层，按需查词、翻页。涉及表头、公式和脚注时，记得点回原页核对。
4. **留下自己的判断。** 从选段打开「辨析 · Dialectica」，摘录会标为「待核原文」。点「写下我的判断」，记录你同意或反对的理由，再请小Z独立对照。用 `/回顾 ` 查找先前保存的判断。

![辨析：自己的原话、修订依据和小Z的判断并排呈现](docs/v1-dialectica.png)

## 临时查资料，不必先导入

在普通对话里写出文件或目录的完整路径，例如：

> 请读 "D:\论文示例" 里的两篇 PDF。分别从哪一刻开始计时？把原句、页码和差异写进这个目录的「计时口径.md」。

指定单个文件只开放该文件。指定目录后，小Z可以在其中新建 Markdown 或 TXT，覆盖已有笔记前会请你确认。路径授权只在本轮有效，读到的内容可能发给你配置的模型。

小Z也可以查公开网页、论文或你给出的链接。公开检索词会直接发往检索服务，默认使用免费公开检索。可在 **设置 → 模型配置 → 对话中的联网查证** 关闭。只想讨论原句时，勾选 **仅使用选段，不查资料库、路径或网络**。

## 用领域整理课程和研究项目

在左侧「思考空间」旁点 **新建 → 领域**。新建课程或研究项目时可以勾选多个领域。展开目录查看对话、资料和笔记；已有对话可以直接拖进目标空间。课程或项目按住 **Ctrl** 拖动可增加关联，点行尾 **…** 也能整理。

![领域目录：同一门排队论课程同时关联流式推理和运筹学](docs/v11-domains.png)

在领域「共享库」中选择 **授权给本领域** 再导入，关联的课程与项目便能查阅该资料。误删时打开「回收站」恢复。要从空白工作台开始，在 **左下角设置 → 学习数据 → 清空学习记录** 中输入「清空」并确认，旧记录会移入本机备份，保留模型配置。[共享与恢复说明](docs/13-release-1.1.0.md)

## 按自己的节奏听课

沉浸课堂把长回答分段显示。点空白处或按空格继续，用左右方向键前后翻段。点右上角「全局浏览」看完整对话，按 Esc 回到刚才那一段。

在 **设置 → 语音设置** 单独填写 MiniMax 语音密钥。默认手动朗读，也可让小Z在课堂上随翻页逐段读。试听与朗读会把要读的文字（可能含资料摘录）发给 MiniMax，按账户规则计费。只读文字无需配置语音。

截图使用合成资料和本地演示答复。普通工作台默认全身，沉浸课堂可切换半身与全身；阅读时小Z收为头像，纯研究视图隐藏角色。

![沉浸课堂：小Z 陪读，选中的原句和回复都在第 3 页](docs/v1-classroom.png)

## 数据和模型

学习记录和资料保存在本机。提问、评估和授权研究时，相关内容会发往你配置的服务，按服务商规则计费。支持 Anthropic Messages 和 OpenAI 兼容 Chat Completions。软件不附带模型或密钥。

使用 GLM-5.3-Flash 时可手动选择 [500K 或 1M 上下文](docs/09-context-500k.md)，保存后生效。学习档会把放得下的少量勾选资料按页随题发送。只想分享一段时，不要勾选整篇，改用选段。窗口大小由服务端和账户实际能力决定。

角色与渲染代码的授权范围不同，详见 [LangCore 来源与许可说明](web/public/assets/langcore-notices/README.md)。文档中提到的 `artifacts/`、`web/evidence/` 和 `dist/` 为本地构建或验证产物。


## 开始协作

v0.2–v0.5 采用[全本地三方协作](team/README.md)。以下是各自一次启动、逐版实施的提示词。先看[四版任务与验收](team/local/roadmap.md)，不再发送云端交接包。

| 负责人 | 交付与边界 |
| --- | --- |
| [本地 Codex A · 40%](team/local/start-codex-a.md) | 宿主、共享接口、Pi、权限、数据、Windows 与最终集成 |
| [本地 Codex B · 30%](team/local/start-codex-b.md) | intelligence/ 和 pedagogy/；检索、证据、教学与记忆算法 |
| [本地 Antigravity / Gemini Neon · 30%](team/local/start-gemini.md) | web/；按[当前视觉基线](team/visual/README.md)持续完善工作台和舞台 |

复用 [v0 契约](contracts/v0.ts) 与 [v0 示例](contracts/examples.ts)，保持「静读 → 选段问答 → 回看原文和板书 → 辨析 → 回到原页」。

## 设计文档

先读 [让人保有自己的判断](docs/08-design-philosophy.md)，了解学生、老师和程序各自决定什么，以及如何用正反例检查产品是否尊重这些边界。现行上下文策略见 [长对话与学习续接](docs/09-context-500k.md)。

1. [产品、工作台与命名](docs/01-product.md) · 人怎样开始、暂停和继续学习。
2. [教学与 Agent 行为](docs/02-learning.md) · 十种预设、L0–L5、非线性学习与证据。
3. [知识与个人资产](docs/03-knowledge.md) · 检索、记忆、手稿、跨领域关联和问题演化。
4. [运行架构与权限](docs/04-runtime.md) · 选型、单主模型、授权、任务与恢复。
5. [交付路线与复用清单](docs/05-delivery.md) · 哪些可以直接用，哪些要重新接线。
6. [七轮 53 项决定](docs/06-decisions.md) · 查具体取舍时从这里开始。

## 本地开发检查

无需密钥的开发演示：在项目根目录执行 `npm run demo:desktop`，按终端提示打开合成论文；只看终端流程运行 `npm run demo:pi`。模型端使用本机测试回复。

使用 Windows x64、Node 24、npm、uv、Python 3.12+ 和 PowerShell 7。真实 PDF 校验需要预先将三份原始论文放入 `artifacts/release-qa/rc1-20261214/papers/`，文件名以 arXiv 编号开头：[PolyKV](https://arxiv.org/abs/2604.24971)、[CSR](https://arxiv.org/abs/2412.11741)、[AudioMAE 剪枝](https://arxiv.org/abs/2504.01690)。PDF 不随源码分发。

~~~powershell
npm ci --ignore-scripts --no-audit --no-fund
node node_modules/electron/install.js
npm --prefix web ci --no-audit --no-fund
uv sync --locked
npm run check
npm --prefix web run typecheck
npm --prefix web test
npm run build:math
npm run build:release
npm run check:package -- --release
npm run check:workbench -- --release
node checks/v2-desktop.mjs
node checks/context-desktop.mjs --release
~~~

生成中文安装程序还需要 NSIS。见 [Windows 打包与验证](desktop/HANDOFF.md)。

首次安装需要获取依赖。检查本身无需个人 API 密钥。根检查包含契约、Pi 隔离、250 张教学卡和索引、20 段标注数据结构、Classic 前端单元、宿主与资料/验算服务、Electron 桥接。单项可运行 `npm run check:runtime` 或 `npm run check:desktop`。工作台接入后另跑 `npm run check:workbench -- --release`，使用组装包的隔离副本，不操作个人数据。

教学卡变更后，运行 uv run --locked python tools/validate_kb.py 与 uv run --locked python tools/rebuild_manifest.py，再核对索引差异。真实研究资料、用户数据、凭证和运行缓存置于仓库外。
