# Parallax · 视差

一款以独立思考为中心的本地学习与研究工作台。可以自己静静读到第 3 页，点一下问小Z；也可以先写出自己的判断，再打开 **Dialectica · 辨析**，核对证据，辨别分歧。

**v1.0.0-rc.4 · Windows x64 预发布。** [下载安装程序](https://github.com/Jianqu0817/Parallax/releases/download/v1.0.0-rc.4/Parallax-1.0.0-rc.4-win-x64-Setup.exe) · [版本说明](docs/11-release-1.0.0-rc.4.md)。更新前从托盘完全退出旧版，备份整个 `%LOCALAPPDATA%\Parallax`。

![沉浸课堂：小Z 半身讲解与板书同屏](docs/rc4-classroom.png)

## 先试一下

- 双击安装程序，安装到当前 Windows 账户，从开始菜单或桌面打开 Parallax。可直接打开 PDF、Markdown 或 TXT 静读。未配置模型时提问会提示缺少配置，不会自动改用演示回答。
- 小Z 在普通工作台默认全身，在沉浸课堂默认半身。用课堂顶部的「半身 / 全身」按钮切换镜头。阅读或窗口较窄时收为头像，纯研究视图隐藏角色。
- 免密钥桌面演示：在项目根目录运行 `npm run demo:desktop`。点「打开学习资料」，粘贴终端打印的合成论文路径，按提示选段提问和辨析。关闭后清除演示数据。只看终端流程可运行 `npm run demo:pi`。Pi、文件服务和持久化实际运行；上游答复由本机测试脚本提供。
- 在“外观与偏好 → 模型配置”设置 Anthropic Messages 或 OpenAI 兼容 Chat Completions。提交问题会将相关上下文发给指定模型。用 `/L2 ` 限制本轮最多追问一个条件，`/回顾 ` 查已保存的历史判断。
- 选择 GLM-5.3-Flash 后可手动启用[学习与研究 · 500K](docs/09-context-500k.md)。500,000 总窗口和 65,536 生成上限是本地请求配置，既有设置不会自动切换。真实端点容量、双文回答与延迟仍待实测。

角色与渲染代码的授权范围不同，请参阅 [LangCore 来源与许可说明](web/public/assets/langcore-notices/README.md)。文档中指向 `artifacts/`、`web/evidence/`、`dist/` 的历史验收材料只在本地保留。

## 开始协作

v0.2–v0.5 采用[全本地三方协作](team/README.md)。以下是各自一次启动、逐版实施的提示词。先看[四版任务与验收](team/local/roadmap.md)，不再发送云端交接包。

| 负责人 | 交付与边界 |
| --- | --- |
| [本地 Codex A · 40%](team/local/start-codex-a.md) | 宿主、共享接口、Pi、权限、数据、Windows 与最终集成 |
| [本地 Codex B · 30%](team/local/start-codex-b.md) | intelligence/ 和 pedagogy/；检索、证据、教学与记忆算法 |
| [本地 Antigravity / Gemini Neon · 30%](team/local/start-gemini.md) | web/；按[当前视觉基线](team/visual/README.md)持续完善工作台和舞台 |

复用 [v0 契约](contracts/v0.ts) 与 [v0 示例](contracts/examples.ts)，保持「静读 → 选段问答 → 回看原文和板书 → 辨析 → 回到原页」。

## 设计文档

先读 [让人保有自己的判断](docs/08-design-philosophy.md)，了解学生、老师和程序各自决定什么，以及如何用正反例检查产品是否尊重这些边界。接手 RC2.2 请看[复审后的待修问题](team/local/rc22-open-issues.md)。

1. [产品、工作台与命名](docs/01-product.md) · 人怎样开始、暂停和继续学习。
2. [教学与 Agent 行为](docs/02-learning.md) · 十种预设、L0–L5、非线性学习与证据。
3. [知识与个人资产](docs/03-knowledge.md) · 检索、记忆、手稿、跨领域关联和问题演化。
4. [运行架构与权限](docs/04-runtime.md) · 选型、单主模型、授权、任务与恢复。
5. [交付路线与复用清单](docs/05-delivery.md) · 哪些可以直接用，哪些要重新接线。
6. [七轮 53 项决定](docs/06-decisions.md) · 查具体取舍时从这里开始。

## 本地开发检查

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
node checks/context-desktop.mjs --release
~~~

生成中文安装程序还需要 NSIS。见 [Windows 打包与验证](desktop/HANDOFF.md)。

首次安装需要获取依赖。检查本身无需个人 API 密钥。根检查包含契约、Pi 隔离、250 张教学卡和索引、20 段标注数据结构、Classic 前端单元、宿主与资料/验算服务、Electron 桥接。单项可运行 `npm run check:runtime` 或 `npm run check:desktop`。工作台接入后另跑 `npm run check:workbench -- --release`，使用组装包的隔离副本，不操作个人数据。

教学卡变更后，运行 uv run --locked python tools/validate_kb.py 与 uv run --locked python tools/rebuild_manifest.py，再核对索引差异。真实研究资料、用户数据、凭证和运行缓存置于仓库外。
