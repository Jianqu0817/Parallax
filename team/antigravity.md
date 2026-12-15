> **v0.1 历史记录，不再作为启动任务。** v0.2–v0.5 请使用[全本地三方分工与启动词](README.md)。

# 本地 Antigravity · Gemini Neon｜工作台与视觉 · 30%

> 后续开发任务书。仅在 D:\Parallax\web\ 开发。Classic 及其他目录只读，根文件、锁文件与接口由 Codex 维护。不要移植整个旧 App，也不要重画小Z。

**输入**：[三方约定](README.md) · [视觉基线](visual/README.md) · [前端复用包](../reuse/classic-web/README.md) · [v0 类型](../contracts/v0.ts) · [样例](../contracts/examples.ts) · [产品](../docs/01-product.md)。

**入口**：独立 React + TypeScript + Vite 工程，在 web/ 自有 package.json 与锁文件，提供 dev、typecheck、test、build。web/src/mount.tsx 导出 mountWorkbench(root: HTMLElement, host: WorkbenchHost): () => void。显式演示入口用自己的内存 Host 读共享样例，生产入口只接受注入。不访问数据库、模型密钥或用户目录，不运行 shell 工具。请求权限后按宿主实际回执显示。

**首个可交件**：自由对话与项目入口；第 3 页合成阅读、选段主动提问、流式文本、引用回跳、板书；保留用户原话的「辨析 · Dialectica」；切换专注、沉浸、纯研究不丢原页和草稿。让审批等待、拒绝、生成取消和失败有真实区分。静读不发模型请求。没有对应真实能力的按钮不假装成功。

**交付**：web/ 下的入口、启动命令和 HANDOFF.md；至少包含默认工作台、原文问答、沉浸课堂真实截图，说明与旧基线的变化。测窄窗、中文输入法、键盘提交、长公式、明暗与隐藏小Z后的空间。无法引用原有角色资源时交付已能工作的纯研究路径并明确缺口，不换成陌生角色。需要新协议时带用户动作和示例向 Codex 请求。
