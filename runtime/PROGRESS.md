# Codex A · 本地集成记录

## 2026-12-16 · 1.3.0 · 正式版

[发布说明](../docs/17-release-1.3.0.md) · [工作区示例](../docs/16-workspace-beta.md)。RC.2 独立验收覆盖首次引导、历史版本、22 份资料中断与续跑、双文引证、GLM 原图及局部和后台核查。简单反例曾多调用一次本地验算，正文仍可能叙述过程。正式包调整引导排版与入口提示，默认使用正式数据目录，预览记录不会自动合并。


## 2026-12-16 · 1.3.0-rc.2 · 等待 Gemini 独立验收

已编译 `dist/v1.3.0-rc.2/Parallax.exe`。首启引导跟随配置第一次启动；资料库区分资料与版本；对话优先复用当前证据，不要求每次追问都查资料。用户将本轮全部验证交给 Gemini，未启动、未测试、未发布；不做升级兼容。见[独立验收任务书](../artifacts/rc13-gemini-qa/PLAN.md)及 [评分表](../artifacts/rc13-gemini-qa/SCORE.md)。


## 2026-12-16 · 1.3.0-rc.1 · 本地候选版

原 2.0.0-beta.2 功能改归 1.3 系列。已构建 `dist/v1.3.0-rc.1/Parallax.exe`，检查 Windows 产品版本、应用清单、说明和真实窗口标题；以隔离的本机用户目录启动，未覆盖 PARALLAX_DATA_DIR，确认默认仍使用 Parallax-v2-Preview，未创建 Parallax 正式库。[验证记录](../artifacts/rc13-local/launch.log)。当前 NSIS 使用正式安装位置，候选版仅用便携目录；正式发布前用隔离环境验收 1.2 升级、任务中断恢复及安装卸载。


## 2026-12-16 · 2.0.0-beta.2 · 主模型看图与工作台上下文

[本地验收与实模记录](../artifacts/v2-beta2/RESULT.md) · [试用指南](../docs/16-workspace-beta.md)。修复 WindowsApps 别名探测；工作台发送可见位置，宿主按授权还原双文与小型对话目录；只读、解绑和路径限制分别说明。历史仅保留学生原话、公开讨论、必要板书和工具线索。GLM-5.3-Flash 已用实包读取论文整页和局部；页图不写进 Pi 历史。样例图出现一次矩形长宽判断错误，精确量值须复核。


## 2026-12-16 · 工作区与研究助手 v2.0.0-beta.1 · 本地试用

[操作示例与权限说明](../docs/16-workspace-beta.md) · 启动 `dist/v2.0.0-beta.1/Parallax.exe`。独立预览数据目录，不迁移正式版。Pi 通过内置扩展注册工具，宿主负责范围、批准、结果和持久化。单轮目录导入与持续绑定分开；项目指令信任与自动同步分别开启。文件工具可撤销，Python 和终端不是沙盒，执行副作用不属于撤销历史。后台核查按页开独立只读会话，最多两路并行，完成的分项可续用。

- `npm run check` 214 通过、2 个外网用例跳过；web 类型检查及 54 项测试通过。涵盖目录读写与解绑、空库同轮导入并读、技能、空间关联、手稿署名、卡片、研究任务、资料撤权及并行核查。
- `npm run build:release` 后 `node checks/v2-desktop.mjs` 实包通过：绑定目录、并排打开第二页、确认后执行 Python、新建和撤销文件、自动同步并在资料库看到第三篇。截图见 [执行确认](../artifacts/v2-desktop-3sSFJS/approval.png) 和 [后台任务](../artifacts/v2-desktop-3sSFJS/jobs.png)。
- `check:package`、`check:workbench` 均加 `-- --release` 通过，包含数学进程、重启恢复原页/草稿/帮助深度/笔记/修订、窄窗和课堂。日志在 `artifacts/v2-host/`。模型用本地回环，公开 PDF 下载用模拟响应，未验证真实模型选工具的稳定性或外网可用性。

## 2026-12-15 · 500K 与资料权限已接入独立候选

[本地结果与操作入口](../artifacts/context500/RESULT.md)｜[设计及选段策略](../docs/09-context-500k.md)。普通档和学习档都按当前授权投影 Pi 原始会话，不用旧回执替代重新查证。GLM-5.3-Flash 的 500K 档须明确选用。Electron 已验证设置、重启、纠正和实际回环请求；未对外部服务和 100 秒质量门槛作结论。

## RC2 二次复验 · 2026-12-15 · 非界面已接入，本轮实包待联调

**结论**：复验使用 [RC2 原始报告](../artifacts/release-qa/rc2-20261215-0946/QA_REPORT.md)，不是旧 RC1 编号。A 线 02/03/04/06/07/08/09 已改，离线和回环见下。原 QA 已证明上一候选五项恢复和动态模型正常；不能替代本轮验收。无新付费调用、无真实资料或配置迁移、未发布。

| 项 | 已改和可复核证据 | 未验 / 限制 |
| --- | --- | --- |
| 02 | [原始会话元数据](../artifacts/rc2-second/model/qa-metadata.json)：Q06/07/09 和 T3 在 thinking 阶段取消，Q08 达长度上限且上报输出 8192，T4 有三条验算请求，未见工具结果。普通 Anthropic 及工具续答原来没有发出关闭思考参数，现与评估一样发送 thinking.type=disabled；[改前](../artifacts/rc2-second/model/baseline.log) / [改后](../artifacts/rc2-second/model/fixed.log) 保留 4096 默认预算和可用工具。明确直答或材料比较不再假定有待反驳的学生主张，不强制板书。[原题六轮 Pi 回环](../artifacts/rc2-second/model/integrated.log)核对证据、页码和不可比提示，未加绕过指令。 | 100 秒为原 QA 的取消条件，不是产品计时器。脚本回答不能证明实模首字、答案质量或 Q06–09 在限时内至少 3/4 完成；T3/T4 也待授权实测。 |
| 03、09 | [SQLite 回放](../artifacts/rc2-second/teaching/replay.jsonl)：S4C 还原省略号之间的连续学生原文后为 supported；S4B 复述未通过，旧 t4 报告为局部表现，保留学生数值论证，不强升为掌握。独立评估判断新增推理及是否依赖提示；程序核对同会话、版本、撤权、原话和顺序，格式或定位失败单列，不覆盖有效记录。[模拟](../artifacts/rc2-second/teaching/tests.txt)区分辅助、独立、自构数例和迁移。 | 回放没有让实模重新判 t4。 |
| 04 | [原文检查](../artifacts/rc2-second/retrieval/README.md)与[百篇出站](../artifacts/rc2-second/papers.json)：修正公式段因多引文被降权、表头和数据行被切开的情况。Q02 免选命中 p3 公式、0.03、K/V；Q05 免选命中 p3 两个表头和 0.6→35.5、ESC-50→256。 | [Q02 原页局部](../artifacts/rc2-second/retrieval/detail.png)根号只盖 3，印刷式为 π√3/(2·4ᵇ)，b=3 上界约 0.04251；正文另报 ≈0.03。封存参考的 √(3π) 与原图不符。文字层丢失上下标和根号范围，已提示核对原图，未改原题库。实模答对率未验。 |
| 06 | S4-t2 原输入明确写了 PolyKV，也传了同版 ref。现按同会话、上一轮单一来源、版本和当前授权核对回指，带学生上一句重新搜，不把旧回答当依据。[结果](../artifacts/rc2-second/benchmark.log) 0→10 条，p9 同段有 single compressed cache、K int8 和 V 3-bit。新选区、换题、空库、撤权及换版另测。 | 只取可定位的相邻学生原话，不复用整段历史。 |
| 07 | 旧[打包 Electron](../artifacts/rc2-second/math-electron-original.log)可解，旧[独立 Node](../artifacts/rc2-second/math-before.log)失败。仅对 Node 导入 resources/app/host.mjs 按真实安装布局定位包根 math-worker；[新临时打包宿主](../artifacts/rc2-second/math-node.log)经 Pi 得 {2, 3} 并代入核对。未扩 PATH 或修改 Electron 搜索位置。 | 新联合包待建。 |
| 08 | [T1/T2 同题回环](../artifacts/rc2-second/model/recall.log)空召回只投影本轮，不表示关闭或无权；无隔离内容、私有手稿或工具授权猜测指令。只给线索、保留异议、先听和改口直答按当前选择，静读零请求。 | 只验证出站上下文，不代替实模措辞评定。 |

**检查**：[契约](../artifacts/rc2-second/contracts.log)通过；[运行时](../artifacts/rc2-second/runtime.log) 43 通过、1 个外网 DOI 跳过；[教学检索](../artifacts/rc2-second/pedagogy.log) 41 通过；[桌面桥](../artifacts/rc2-second/desktop.log)通过。全新临时项目导入 101 份 1836 页共 18.85 s，五题冷/热中位 135/103 ms，最慢 180/162 ms，Q06–09 双文 25/36/61/61 ms，Q17 空。重放入口 node checks/rc2-benchmark.mjs、node --test artifacts/rc2-second/model/replay.mjs、node artifacts/rc2-second/teaching/replay.mjs。

**恢复联调**：本轮未见 web/UI_HANDOFF.md 的“RC2 二次复验”。Gemini 交接 01/05、偏好与待核呈现后，A 对照新选择器，依次运行 `npm run build:rc2 -- --second`（独立 dist/v1.0.0-rc2.2，保留旧包）、`node checks/math-package.mjs --rc2 --second`、`node checks/desktop.test.mjs --workbench --rc2 --second`、`node checks/rc2-project.mjs`。最后一项已准备，尚未实跑，覆盖改名建新会话、共享/私有、动态角色、1280×820 右侧引用、反例修订重启、撤权和自由/隔离项目。实模授权后再按 QA 原题复验，不将回环正文当作模型结果。

**Gemini 本轮偏好映射**：「只给线索」请用 action:"ask", intent:"direct", helpCeiling:3（可保留 socratic），此处 direct 表示现在就要一条线索，上限仍是 3。当前 explore + socratic 会走探索开场 L2「不给提示」，与按钮目的相反。若「听我说完」不需要追问则用 0，仅需澄清才用 1。「直接讲」ask + direct 的实际能力上限为 4，不需要委托。初次打开的材料比较不要默认替用户声明已经有观点。

本次 A 接管非界面部分，Gemini 独占 web/。本会话运行时声明上限 4（主代理 + 3）；已同时启动 3 个 GPT-6.3 Astra 分管 02、04/06、03/09，均已交件。07、08 和共享接线由主代理处理。全局目标后改为 5 个子代理，当前会话没有收到运行时上限刷新，也没有可用的无中断重载入口；未另起空任务试限。教学子任务误用 scb 可能替换系统剪贴板内容，未读取剪贴板。

**Gemini**：[AbilityRecord](../contracts/v03.ts) 增量 verification?: "failed"。正常例 {status:"supported",quote:"排序未变",reason:"给出了反例"}；定位或格式失败例 {status:"insufficient",verification:"failed",quote:"",reason:"引文未能定位…"}。后者请优先显示「评估待核」及原答、允许重评；不显示为没掌握。既有有效记录不被核对失败覆盖。普通材料比较用 intent:"direct"，辨析自己的观点用 intent:"review", ownReasoning:"shared"；学生改口按本轮意图和显式帮助上限。仍使用现有 Turn 和权限回执。

基线以 [12 月 15 日 QA](../artifacts/release-qa/rc2-20261215-0946/QA_REPORT.md) 为准：后续 Clair 已通过五项重启，旧首件结果仅保留作历史。待 web/UI_HANDOFF.md 的本轮“RC2 二次复验”交件后合包，保留原包与 QA 数据。

## 1.0 RC2 · 2026-12-15 · 宿主通过，Clair 首件未过重启验收

**Gemini 实包复现**：[测量](../artifacts/workbench-t4syA4/rc2-state.json) · [重启后](../artifacts/workbench-t4syA4/06-reopen.png) · [选段输入](../artifacts/workbench-t4syA4/selection-900.png)。验收命令 node checks/desktop.test.mjs --workbench --rc2。第 3 页摘录→提问→看板书→辨析后保存修订（依据“队列可能变长”）→返回阅读位置→沉浸再退出→帮助 3→输入“明天先核对排队时间”→关窗重启。原会话两轮和点击引用回到第 3 页成功，自动恢复原页、草稿、帮助、笔记、修订链均失败。900×620 发送前按钮实测可见，选段工具条的“高亮”被伴读遮挡；关注[回页后的底部](../artifacts/workbench-t4syA4/02-source.png)及遮挡回复问题。

**Gemini：已读 web/UI_HANDOFF.md。第五节列的接口已经可以调用，当前 web/src 尚未调用以下 RC2 能力。请在 web/ 继续接线，不要将浏览器预览当作持久化验收。** 优先接 saveWorkspace/loadWorkspace/onBeforeClose（原会话关窗、切换前提交，恢复前不要覆盖原值）、listSpaces/changeSpace、项目授权第二选项与撤权、模型设置、全文查找；其余见下方签名。普通材料问答不要传空数组。模型保存 apiKey 只交给宿主，界面不保留。论文卡 verify 后刷新 library；保存独立学习经历 kind=episode 可无 taskId，改判可传 revisionReason。请在 UI_HANDOFF 留下一版实际接入状态和选取器。A 已实现品牌图标、原生 Mica、系统通知、关窗前等待保存；如根画布完全不透明请给桌面导航区域留出底色透出空间，纸面仍实色。

- **已接入**：B 的 retrieve、verifyCard、judgeEvidence 和 memoryMarkdown 已在生产宿主调用。核验必须先深读、逐字验证、再由 verifyCard 判定；不将深读或用户纠正直接视为已核验。复述检查只给关联的公开片段与 turnId，独立 Pi 不共享会话和工具。项目导入与原会话授权隔离，按当前版本查；显式旧版仍可回页，撤权后查、读皆拒。证据和记忆只在本次 Pi 请求投影，不把全库片段当作后续会话上下文。工作区独立于记忆；同项目迁回原归属，目录与导出提供项目、问题、修订对照。
- **宿主通过**：[契约](../artifacts/rc2/contracts.log) · [运行时 39 通过、跳过联网 DOI 1 项](../artifacts/rc2/runtime.log) · [B 37 通过](../artifacts/rc2/pedagogy.log) · [Electron 探针](../artifacts/rc2/desktop.log)。包含独立临时数据下关窗前最后一笔、加密凭据重开与不回显、草稿切换和写失败回滚、撤权、真 HTTP 回环 401/403/429/500/断连、拒绝审批暂停、零正文/部分截断、取消后板书与可见文字重开。100 秒来自旧测试脚本，未添加产品超时。
- **百篇同题**：[原文、逐次耗时和分段计时](../artifacts/rc2/papers.json) · [回环](../artifacts/rc2/benchmark.log)。node checks/rc2-benchmark.mjs 从 QA 公开原件导入全新项目：100 篇加 1 份扫描件共 1836 页，导入 17.69 秒。五题冷/热中位 15428/15610 → 108/101 ms，最慢 30525/31382 → 167/170 ms；无查询结果缓存。Q06–09 双文分别 26/32/53/56 ms（中位 134 → 42.5 ms）。同项目新会话不手选资料走 Pi 回环 Q01、07、10、17，均触发检索；隔离项目和自由会话无资料。回环计时不是实模速度。
- **原文质量**：Q06 有 PolyKV p9 int8/3-bit/BERTScore 和 CSR p5/7 LongBench，口径不同。Q07 Vista p5 有 LLaVA/50.30 与 Video-LLaMA2/36.40，ReMem p6 有 Qwen/1 fps/43.6；需按列和骨干区分。Q08 V-Rex p9/12 与 Cachemir p3/11 分别为 A100、ReSV/DRE 和 FHE、MOAI/THOR，不能混比加速。Q09 PAN-SD p7 的 b=128、0.62 与 Hybrid Spark p27 的 DSpark/n-gram 条件不同。Q10 首轮 0/2 已恢复 V-Rex p2 和 ReMem p1，不保证找全所有机制；Q15 p5 hostname、p8 Abort/26.3；Q16 纯图和 Q17 无关题空；Q18 p9 明示未报 TTFT。表格只核文字层，以上非教学效果或实模答案评分。
- **实包**：[独立测试构建](../dist/v1.0.0-rc2/Parallax.exe)，未发布。Electron 生产入口、静读、选段、Pi 回环、白板、辨析与修订、沉浸、重启后引用回页已运行。125% 下请求外窗 1093×614、900×620，实测内容区 1080×578、888×584，均可翻页；小窗选段发送成功。完整 RC2 桌面验收以[此项失败](../artifacts/rc2/clair.log)为准，待 Gemini 交件后重建复测。只在独立 PARALLAX_DATA_DIR 下试用。

- **实包通过的既有路径**：node checks/version.mjs v0.2 至 v0.5 分别加 --rc2，使用独立临时副本。[双文比较与框选](../artifacts/v1.0.0-rc2-v0.2-GnlNh8/region.png)、[临时短课跨重启返回](../artifacts/v1.0.0-rc2-v0.3-BcnvWk/resume.png)、[主动选择排序不变实验、批准并保存真实回执](../artifacts/v1.0.0-rc2-v0.4-GYFXjs/receipt.png)、[记忆改判](../artifacts/v1.0.0-rc2-v0.5-YMPEEH/revision.png)与[撤回隔离](../artifacts/v1.0.0-rc2-v0.5-YMPEEH/isolated.png)。短课返回用的是原有 ReturnPoint，不能代替普通工作区恢复。系统托盘与实际材质降级未做人工验收。

**下一次联调**：Gemini 在 web/UI_HANDOFF.md 更新消费清单后，A 运行 npm run build:rc2、node checks/desktop.test.mjs --workbench --rc2，并从新建空间实际验证项目授权、隔离、模型配置、全文查找和论文卡核验。不要用 build:release。现有测试包如需手动隔离启动，在项目根运行 `Start-Process -FilePath .\dist\v1.0.0-rc2\Parallax.exe -Environment @{PARALLAX_DATA_DIR="$env:TEMP\Parallax-Clair-RC2";PARALLAX_API_KEY=$null}`（PowerShell 7.4+，只使用合成资料，不自动配置模型）。

**首轮复现（已修）**：artifacts/rc2/q10-candidates.json 共 338 段，Q10 首跑 0/2；Q15 单篇全页也返回空。

**已提供接口**：

- Gemini：请消费 [contracts/rc2.ts](../contracts/rc2.ts) 与 [成功/受限例](../contracts/rc2.examples.ts)，tsc 已通过。均作为 WorkbenchHost 可选方法。listSpaces()/changeSpace(edit) 管理永久空间；open({kind,id}) 使用稳定 ID。loadWorkspace(conversationId) 新建返回 {}；saveWorkspace(id,patch) 浅合并，数组全量，取消上限传 null，保存成功返回 savedAt，失败 reject。字段对齐 SessionSnapshot，不传页正文/图片。切换前带**原 ID**保存；使用 host.onBeforeClose?.(async()=>{await flush()}) 注册关窗前清空防抖，失败抛错留在原窗口。每次持久化不得自动写记忆。
- 资料：importSources(id,mode,"project") 须明确授权给项目；缺省仅当前会话。library 返回 grant，撤销用 revokeSource(id,resourceId)，全文 findInSource(id,ref,query) 返回 hits 与 unavailablePages。问答不手选时省略 Turn.sources（显式 [] 表示不检索），searchSources 的 [] 仍是当前库。paperCard 新增 verify。getModelSettings()/saveModelSettings({model,baseUrl,api,apiKey?}) 仅返回密钥是否已配置，留空保留同地址凭证；权限说明见 accessLabels。
- B：检索沿用 retrieve({query,sources,blocks})；其余接入见上，当前无待补签名。
- 本轮不使用真实用户数据、付费 API 或已发布目录。Gemini 请在 web/UI_HANDOFF.md 标明可接入时点和窗口相关需求。

## v0.1 已接通
已消费 web/src/mount.tsx、mountWorkbenchWithOptions、pedagogy/index.ts 与 assessment.ts；npm run check、Windows 回环联调通过，截图 artifacts/workbench-3cowaI。A 已结束 pedagogy/ 写入，**现在起由 B 独占教学策略和 intelligence/**。A 只收尾 Z.ai / Pi 协议适配、包与集成。Gemini 请同时处理 runtime/HANDOFF.md 的交接项，尤其固定表 3 草稿、compare 只传原话、按会话保存工作台状态和恢复真实资料页数。

## v0.2 进行中
共享增量为 contracts/v02.ts + v02.examples.ts；B 请从 intelligence/index.ts 具名导出 retrieve、buildCard。Gemini 继续以 mountWorkbench(root,host) 为生产入口，勿删除恢复入口。接口落地后在此标明。
### v0.2 可接入
已提供 contracts/v02.ts + v02.examples.ts，WorkbenchHost 可选扩展 LibraryHost。B 在 intelligence/index.ts 导出 retrieve: Retrieve 与 buildCard: BuildCard（同步纯函数），blocks 为单页，传入获准原文，语义得分缺失表示模型未配置。Gemini 直接 host.library/importSources/pageView/selectRegion/searchSources/paperCard，Turn.sources 指定比较版本，Anchor.region 为归一化左上坐标；空引文仅可作图像位置。v0.1 两个只读查询和 assess 入口已可用。请在各自 PROGRESS 记录接入。

## v0.3 接口可接入（v0.2 仍并行接线）
contracts/v03.ts、v03.examples.ts。B 在 intelligence/learning.ts 导出 coach: Coach 和 judgeEvidence: JudgeEvidence，评估提示和输出格式由 B 对齐，judgeEvidence 默认不足；cards 返回教学卡 ID，instruction 仅教师指令，不含用户原文、偏好或证据。Gemini 使用 route/changeRoute/coaching/abilities，host.assess 已增补 ability，完成后查询 evidence；短课 return/merge 后读本次快照 restored。A 保留权限和证据最终写入。

v0.1 实测包 dist/v0.1/Parallax.exe，GLM-5.3-flash + Z.ai Anthropic。artifacts/live-initial.json 第一次问答成功、辨析失败；artifacts/live.json 正式包两轮成功，均有板书。B 注意：要求“两句话”时主模型仍冗长，作为自然偏好回归项。

## v0.4 接口可接入
contracts/v04.ts 与 v04.examples.ts，WorkbenchHost 可选 ResearchHost。B 现有 intelligence/research.ts 的 planResearch、mergeResearch 入口可直接消费，请保持稳定；实验执行及回执由 A 独立实现。Gemini 使用 research(id) 读取状态（有运行任务时轮询），saveQuestion 可把已知问题 ID 关联至当前会话；所有任务按原会话控制。publicQuery 仅填明确同意交给 Crossref 的公开关键词，review 为可选独立模型审查，实验会进入 waiting 等用户按次授权。

v0.2 已消费 B 和 Gemini，组装 dist/v0.2/Parallax.exe，真实目录、排序、重开第三页及 Pi 回环联调见 checks/library.test.mjs。语义分为授权语料局部共现向量，不是预训练跨语种模型。
## v0.5 接口可接入
contracts/v05.ts 与 v05.examples.ts；B 保留 intelligence/memory.ts 现有 memoryCandidate/recallMemory 与 compareMemoryRuns。Gemini 使用 host.memory(id,query?) 和 updateMemory(id,action)，id 为会话。自己的 idea/preference 可手工输入，或整句原话带 turnId；claim 带 anchor，opinion 带 turnId，ability 带 evidenceId，observation/task/episode 带 taskId。current 默认同所属空间，自由对话单独；isolated 仅该会话；指定范围以 conversationIds 为准。导入导出弹系统目录框，外部编辑确认后再更新。

**Gemini 阻塞 v0.2（Windows 实包验证）**：空库第一次点「资料库与跨论文检索」，「导入文件」持续 disabled。LibraryPanel.tsx:55 监听 libraryLoading，空库请求完成立刻再次刷新，死循环。见 artifacts/v0.2-5CeV9z/failed.png。请仅在初次打开或切换会话时取库，验证从空库导入。并将检索结果表头的长 UUID 换为真实文件名及短版号以保证可读性。修后更新 web/PROGRESS.md，我将重打 v0.2。

**Gemini 请优先看 v0.2 空库阻塞（上条）和 v0.4 实际权限**：A 已接入 B 的 v03/v04，v03 包短课退出重开回到 PDF 第 3 页，L2、草稿恢复成功。请把研究面板的窗口策略更改发 host.setExitPolicy?.(policy)（未设置时原生询问）；公开检索和实验会分别等待授权，统一按钮用“批准本次操作”，不要将 Crossref 检索写成实验。saveQuestion 的第三参可以凭用户粘贴已有问题 ID 关联另一会话，研究快照仅返回本会话可见项，不能靠列出另一会话问题来关联。不要默认将前两篇全部发审查，请沿用用户显式选中的资料。

## v0.3 已接通 / v0.4 已接通
v0.3 实包 artifacts/v0.3-BlrcQF 重启后返回 PDF 页3且草稿/L2恢复。artifacts/live-study.json：GLM-5.3-flash 真实中文查询两篇英文合成资料，命中5/3页并识别硬件和计时差异，首答7040 ms、输入1056 tokens，反讲后隔离评估保留逐字支持证据；单例不是教学效果。v0.4 实包 artifacts/v0.4-EfGD8g 审批时前台可聊，实跑合成排序回放；取消、收窄与恢复见 checks/praxis-tasks.test.mjs。
**给 B**：artifacts/live-memory.json 为真实 GLM 配对测量。640 单元 3/4 漏 counter，301 tokens，11640ms；3000 单元 4/4 多 weather，447 tokens，5698ms。A 将对显式问题回查先限定 questionId 再召回。**给 Gemini**：Turn.recall?:{questionId?:string; history:boolean} 可用于“按该问题回查改判”；无此信号时可通过 /回顾 进行历史检索。请确认看到 v0.2 空库死循环与 v0.4 审批更正（见上）。

已看到空库修复，正在回测。**Gemini 如仍在处理**：要把最新的界面修复应用到 v0.2–v0.4 的独立旧宿主，请按 host.route / research / memory 是否存在隐藏对应不可用的侧栏和标签页（不影响 demo / v0.5）。不要暴露无接口的操作。

**v0.5 生产联调结果给 Gemini**：实包能手工写 idea、改判；但目前新增记忆似乎只有 idea / preference，缺少从真实实验回执到记忆中心的消费入口，而且未指定问题的手工 idea 在已存在问题时会被回查选项默认第一项过滤掉。请提供把当前问题和已完成实验保存为记忆的明确动作（updateMemory(id,{type:"save", item:{kind:"observation",text:task.observation,taskId:task.id,questionId:task.questionId}})），保存 idea 也能选 questionId，回查默认允许不指定问题，不要自动用第一个问题。避免把普通对话自动保存。

## 本轮归档 · 2026-12-14 · A/B/Gemini 已接通

以下覆盖上文的进行中状态。默认入口 [v0.5](../dist/v0.5/Parallax.exe) 和 [当前包](../dist/Parallax/Parallax.exe)。保留的是版本目录，启动时不要只复制 exe。Windows 本机 x64 验证，未在全新机器安装。B 的 intelligence/index、learning、research、memory 和教学策略均已接入；Gemini 的 mountWorkbench 和恢复入口、四个面板均已实际消费。UI 截图仅含合成资料。

| 构建 | 真实宿主验收与证据 |
| --- | --- |
| [v0.1](../dist/v0.1/Parallax.exe) | [实模问答和辨析](../artifacts/live.json)。第一次辨析失败，缩短要求后的两轮完成。 |
| [v0.2](../dist/v0.2/Parallax.exe) | Gemini 已修复空库刷新，实包 [双文检索](../artifacts/v0.2-l2rYVO/compare.png)、[PDF 区域](../artifacts/v0.2-l2rYVO/region.png)通过；两篇非同口径的英语合成资料，静读和核查零聊天请求。目录增量、外部修订后旧页回跳、卡片纠正见 checks/library.test.mjs。 |
| [v0.3](../dist/v0.3/Parallax.exe) | [重启返页](../artifacts/v0.3-ioRYWs/resume.png)。[实模结果](../artifacts/live-study.json)中独立评估逐字引用反讲，解释能力仅本例有支持。跳过、提示与证据、拒绝重排另见 checks/learning.test.mjs、pedagogy/tests。 |
| [v0.4](../dist/v0.4/Parallax.exe) | [审批期间前台对话、实际执行](../artifacts/v0.4-EMj50I/experiment.png)。三条合成请求 MAE 3→1 token、排序改变 0、按时数 2/3→2/3。Crossref 题录检索单独联网测过。checks/praxis-tasks.test.mjs 覆盖暂停、重启、收窄、取消、拒绝、未重放和检查产物缺失。 |
| [v0.5](../dist/v0.5/Parallax.exe) | [改判](../artifacts/v0.5-PYdCwQ/revision.png)、[隔离与重建](../artifacts/v0.5-PYdCwQ/isolated.png)，[实包 GLM 框选回跳](../artifacts/v0.5-c0HvCh/region.png)，[实模原答](../artifacts/v0.5-c0HvCh/answer.txt)。工作台和模型走真实链路，系统选框使用隔离的合成文件路径。旧一页路径在 [v0.5 回环回归](../artifacts/workbench-nr5sMI/) 亦通过。 |

- [实模记忆对照](../artifacts/live-memory.json)：同题各一次，短档 640 UTF-16 单元漏反例（3/4），长档 3000 多一条无关项（4/4），均未把旧判断当现行。生产指定问题时先按范围、问题过滤；[重启后实模回顾](../artifacts/live-research.json)在另一会话准确找回原判断、合成回放、改判和待查条件，首字 25294 ms，输入 1775 tokens。合成时间线不替代长期学习效果。
- 独立研究审查第一次未完成，[单独复核](../artifacts/live-review-length.json)碰到输出上限。对结构化核查显式关闭扩展思考后，[再次独立复核](../artifacts/live-review.json)有输出，但未通过锚点/条件门控的意见只列缺口。模型提出的反例并非实际回放，不用它代替试验；v0.5 进一步标记为待验证提案。实测未重放实验。
- 已保留文件级接续：旧宿主后配新版工作台，可能显示该版尚不可用的标签；Gemini 负责按能力隐藏。已接入 keep_evidence 工具以自然语言请求保存当前选段或最近合成实验，必须用户确认。记忆面板的手动录入以个人判断、偏好为主；既有研究问题时回查控件可能默认选中首个问题。未授权实际私人论文、自动下载大模型和真实迁移。

## 1.2.0-beta.2 · 本地试用（已接通）

已将小Z口型修复打入 dist/v1.2.0-beta.2/Parallax.exe。独立测试目录、模拟模型流与真实桌面渲染：工作台等待、输出、暂停、续写、完成；沉浸课堂输出、完成和手动停止。脚本与实拍：artifacts/preview-1.2.0/motion/verify.mjs 及 test-xWZr60/。与 beta.1 共用测试数据，切换前退出旧测试版。未发布，语音留待后续。

## 1.2.0-beta.3 · 本地试用（已接通）

已将课堂分页和 MiniMax 朗读接入 dist/v1.2.0-beta.3/Parallax.exe。contracts/voice.ts 的可选能力由 Electron 桥实现，不依赖主模型。desktop/voice.ts 沿用 Classic src/grounding/tts_minimax.py 的 T2A v2 请求、分帧和终帧去重逻辑，独立 voice.json 保存语音参数和加密的密钥，不将 MP3 写到学习目录。接口与音色参考 https://platform.minimax.cn/docs/api-reference/speech-t2a-http 和 https://platform.minimax.cn/docs/faq/system-voice-id 。
合同类型与 check:desktop 8 项通过。artifacts/preview-1.2.0/voice/ 下使用合成模型流、测试 MP3 和模拟 MiniMax 响应验证了真实 EXE 的试听、手动朗读、停止、缓存重播、课堂逐页、历史高亮与返回、表格定位。集成脚本最后一条停止测试原来只送到句号，仍等下一字确定引号边界，未开始播放；补充后续文字后 cancel.mjs 专项通过（test-gE6HLM）。未用实际账户发起计费请求，待用户在“语音设置”中保存并试听。无发布。

## 1.2.0-beta.4 · 统一设置（本地试用）

D 盘空间不足，打包脚本接受 --output，默认路径不变。本次 npm run build:release -- --output=%USERPROFILE%\Documents\Parallax-Preview，实包为该目录下 v1.2.0-beta.4/Parallax.exe。已在隔离目录验证真实窗口、模型设置保存、模拟语音试听和离页停播。实拍在同级「设置预览」。未发布。
