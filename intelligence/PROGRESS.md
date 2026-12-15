# Codex B · 本地交件记录

## 1.0 RC2 · 已接通（宿主源码） · 2026-12-15

[A 的交接记录](../runtime/PROGRESS.md)已确认消费 retrieve、judgeEvidence、verifyCard、memoryMarkdown。Node 24 的 `npm run check:pedagogy` 37/37，B 线 TypeScript strict/noEmit 通过。没有付费调用、读取个人资料或改写 QA 目录。实包和用户界面验收归 A 与 Gemini。

### BUG-05 / 03 / 04 · 双文与未命中

- 保留 [retrieve({query,sources,blocks})](index.ts)、features、terms、paragraphs。点名用版本身份，库检索不把“Streaming”“Video”这样的标题前缀当成点名。分开段落相关性、页级索引分、实测条件、图表行与正文、新增主题和已覆盖页。按内容边际收益和原文长度选段，不固定均分；摘要单独标缺，查不到的指定版本在 gaps，全库无关题在 limitations 提示，绝不制造虚假来源 ID。
- 可复现[合成候选 pair](tests/rc2.test.mjs)：比较 Signal 与 Beacon，前者 8 个高分候选，后者强摘要、弱正文 p5/p6；预期找回排队条件和批量。移除正文则明确缺证。另测 Photonic Crystal 不能用 crystal + latency 凑数。中文检索英文、英文检索中文、原文逐字定位、同名版本见[检索测试](tests/retrieval.test.mjs)。
- [公开论文离线重放](tests/rc2-papers.mjs)：在仓库根运行 `node intelligence/tests/rc2-papers.mjs --all`，加 `--quotes` 看原文。读取 [封存题](../artifacts/release-qa/rc1-20261214/evidence/qa-ground-truth-20.json)与 100 篇公开 PDF 共 1,835 页，按 unpdf 提取，直接把全页交排序器，无索引分。A 的 101 份含额外一页纯图。7/7 通过，核对版本页内逐字片段、关键术语与数值，双文还核对候选倒序和每篇至少 3 个不同的非首页证据页。不是实模回答评分。
- RC1 全页无分离线复现 Q06–09 两侧分别 5:1、1:5、2:4、2:4，说明候选完整仍有失真；另见 [RC1 实模记录](../artifacts/release-qa/rc1-20261214/evidence/papers-live20.json)与[离线基准](../artifacts/release-qa/rc1-20261214/evidence/papers-benchmark-results.json)。以下为 RC2 逐题实测，页数不是推理结论。A 同库结果见 [papers.json](../artifacts/rc2/papers.json)。

| 题 | 可回跳依据与限制 |
| --- | --- |
| Q06 | PolyKV p2/5/6/9 的模型、PPL、BERTScore、int8 / 3-bit；CSR p5–7 的 Llama、LongBench、CSR-4 表行。任务和指标不相同。 |
| Q07 | Vista p5 表 1 同时保留 LLaVA、50.30 和 Video-LLaMA2、36.40；ReMem p6 表 1 有 Qwen、1 fps、43.6。需对齐骨干、子列和帧率。 |
| Q08 | V-Rex p9/12 的 A100、ReSV、DRE；Cachemir p3/11 的 FHE、MOAI、THOR、48.83/67.16。加密场景与硬件基线不可混比。 |
| Q09 | PAN-SD p6–8 的 GEC、大批量与 0.62×；Hybrid Spark p10/27/29 的 DSpark、n-gram 和编辑距离。模型、任务及批量不同。 |
| Q10 | 直接重放 A 的 [338 段候选](../artifacts/rc2/q10-candidates.json) 排序约 65 ms，首轮 0/2 → 2/2。V-Rex p2 讲 ReSV + DRE，ReMem p1 讲 SCM + RVM。Vista p3–4 的机制段不在该批候选内，未用参考文献页补；不能据此称查全。 |
| Q15 | Conveyor p5 hostname、p8 Validation 图中的 Abort 及 26.3。图中仅取可见文字，数值、图例仍需对图。 |
| Q17 | 全库离线 6 个假阳性 → 0，并提示未找到相关原文。RC1 聊天未调用检索另属宿主问题。 |

### BUG-09 / 11 · 独立评估与论文核验

- [judgeEvidence](../pedagogy/assessment.ts) 和独立评估消费同题 teacherHints（发言或板书及 turnId）。学生未填 hints 也核对教师原文；有教师底稿时须辨明新增解释或迁移，复述、提示后完成、独立表现分别处理。未提供 teacherHints 与已检查但空数组有区别。见[模拟学生](../pedagogy/tests/learning.test.mjs)。宿主目前只取上一轮的相关公开片段；改写复述仍依赖独立模型判断，未验证真实模型。
- [verifyCard(card, blocks)](evidence.ts) 由 [runtime/library.ts](../runtime/library.ts) 在深读后显式核验时调用。返回 verified、limitations；比对指定版本、页码、逐字引文及正文/数据行。覆盖页和引用页分开，摘要、无依据、错页、陈旧版不通过。核验不覆盖用户纠正、图像内容或因果结论。

### BUG-14-B / 19 · 可读修订

- [memoryMarkdown(item,visible,{project,question,revisionReason?})](memory.ts) 返回可读 Markdown（含 YAML），复用同一批授权记录的 supersedes、revisionReason、来源和反证。保留旧表述、条件和现行判断；理由缺失明示，不拿条件或关联意见冒充理由。撤回、来源失效不输出；修订理由仅随可见关系送入回查上下文。见[导出用例](tests/rc2.test.mjs)与[撤回测试](tests/memory.test.mjs)。
- [A 的记忆服务](../services/memory/index.ts) 已引用并负责归属、落盘、独立经历及迁回。可读视图不覆盖可编辑原文。B 未在真实资料上做迁移。

---

A 已交接 pedagogy/。保留 v0 出口；不另装模型、服务或依赖。B 只计算候选和建议；A 核实授权、来源、执行与最终写入。以下「已接通」标明接到哪层，桌面放行看 [A 的记录](../runtime/PROGRESS.md)。

## v0.2 · 已接通（资料服务）

- [index.ts](index.ts)：`retrieve(comparison)`（[共享样例](../contracts/v02.examples.ts)）→ SearchResult；`buildCard({source, blocks, depth:"deep"})` → PaperCard。按实际版本传获准页块、原查询、点名版本（保留缺页项）。`catalogue(block)` 是 L0，`proposition(evidence)` 是 L1；初读/深读按章节取至多 3/9 段，L2 按 anchor 回原页。卡片是原文摘录，图表只核文字层，不把未读图像当测量。
- [runtime/library.ts](../runtime/library.ts) 已接两个主出口并复核原文。[services/search](../services/search/index.ts) 复用 terms 做 SQLite 全文及范围内共现向量。本域补段落 BM25、标题、缩写、双语标签和术语扩展，融合页级分数。纯语义单段候选阈值 0.5 待校准；多段仅有页分不兜底首段。真实多语向量模型、私人论文库未测。
- [检索回归](tests/retrieval.test.mjs) 5 组通过。中文“哪篇降低了端到端延迟”“Alpha 和 Beta 谁更快”正反序均命中 A p3 / B p5，保留 service time 与 end-to-end latency、排队与 GPU 差异。撤掉 B 后只剩 A p3 并报 B 缺证。曾误捡 A p1 转引，已修正。覆盖同名版本、摘要、无命中、页眉误命中、缩写与历史画面。新双语标签“双折射（birefringence）”能定位到英文表 7，保留行值与脚注，不取表 70。
- [宿主索引测试](../checks/search.test.mjs) 2 项通过：借双语共现桥由「星云」召回无中文字的 silicate dust，去桥后无分。A 已记录 v0.2 组装，后续别名、表格与误引修订请纳入下次打包。

## v0.3 · 已接通（教学服务及提示入口）

- [learning.ts](learning.ts)：`coach({turn,route,availableCards})`、`judgeEvidence({answer,goal,report,hints,ability,now})`。A 的 services/learning 与 runtime 已调用。保留 [composeGuidance](../pedagogy/index.ts)、[assessmentPrompt](../pedagogy/assessment.ts)。教师只追加 coach.instruction，按困难从可用清单取至多两张卡，短策略简编自 knowledge-base 同 ID 卡，见 [cards.ts](../pedagogy/cards.ts)。目标、任务、偏好放用户层，意图由本轮主模型解读。composeLesson 与 suggestRoute 支持显式困难、先备自述、分支及返回。拒绝后不自动再提同一建议。
- 隔离评估传 ability、turnId、goal、task、hints、answer。报告例：`{"turnId":"t7","ability":"explain","kind":"performance","quote":"总共十秒，其中等了四秒。","help":"none","verdict":"supported","reason":"区分等待与总时长。"}`。未获提示须明示；缺信息、定位不符或解析失败不判独立完成。复习间隔是建议，不推断稳定掌握。
- [模拟学生](../pedagogy/tests/learning.test.mjs)：自述跳过和教师代答 insufficient，自然反讲 supported，提示后 assisted。教学 17 项通过，含 2,688 组输入。A 反馈“两句话”已纳入句数与停止位置策略，实模遵循待测。另跑 [宿主学习服务](../checks/learning.test.mjs) 2 项通过：重启恢复嵌套短课、拒绝重排保留主线、去重、撤回及按范围查证。模拟报告只验证门控。

## v0.4 · 已接通（研究任务源码及合成执行回执）

- [research.ts](research.ts)：`planResearch({original,scope,test:{kind:"rank",quantifier:"always",jobs:rankJobs}},search,pages)`。按 v04 的显式 experiment 选择量词，未选则省略 test。独立 Pi 只接 plan.review。A 确认执行与产物后 `mergeResearch(plan,{reviews,executed:{receiptId,artifact,observation}})`，按锚点、争点和条件归并，保留冲突。读 stop、gaps 和 inference。已在 [任务执行器](../services/praxis/tasks.ts) 引用。
- [离线回归](tests/research.test.mjs) 4 项通过。双请求合成回放固定排序 MAE 2→0 token、按时数 1→1；改排序的正对照 +1。另以 A 的 rankJobs 在本域临时目录运行 runExperiment → readExecution → mergeResearch，实际收到三请求合成轨迹：MAE 3→1 token，顺序改变 0 处，按时数 2/3→2/3，足以否定严格必增。无回执、缺产物、计数矛盾不出结论。跨会话与实模审查由 A 验证。

## v0.5 · 已接通（记忆服务源码）

- [memory.ts](memory.ts)：A 的 [evidenceReader](../services/memory/evidence.ts) 已用 memoryCandidate。复用 v05 类型，按明确意愿、作者与依据分型，不从日常对话猜偏好。宿主先限定可见范围，传 `recallMemory(rows,{scope,additionalScopes,now:Date.now(),query,questionId,history:true,budget:800,withdrawn,withdrawnSources,superseded})` → records、context、units、omitted。历史回查才开 history。索引重建仍传撤回与被修订 ID，不能因撤回新版复活旧结论。shortCircuit 要求两端可见且给出相似机制和失效条件。
- [记忆回归](tests/memory.test.mjs) 6 项通过：跨 120 天的合成猜想、反例、改判、新证据，混入 30 条无关经历。移除重复原话和位置字段后，完整输入 1,106→775 个 UTF-16 单元；800 预算由 2/4 提至 4/4，5,000 预算也为 4/4。两档均无旧结论误作现行、无无关经历注入。覆盖撤回、隔离、单来源撤销、到期和能力原话。不是 token 计费或长期实测。
- A 的 [记忆服务](../services/memory/index.ts) 已调用 recallMemory。当前仅传 query；“为什么放弃这个想法”无主题词时需 A 传入已绑定的 questionId，并为改判回查显式开启 history，不能靠猜测选一段往事。measure 可按实际模型计数。相同问题、范围、模型的长短记录交 `compareMemoryRuns([{expectedSources,relevant,obsolete,short,long}])`，每档 sources、injected、current、units，可附 inputTokens、firstReplyMs；未取得配对数据时不填耗时和 token。

## 复现

在 D:\Parallax 用 Node 24 运行 `npm run check:pedagogy`、`node --test intelligence/tests/*.test.mjs`（共 32 项）。另 4 项宿主服务测试用本域临时目录运行 `node --test checks/search.test.mjs checks/learning.test.mjs`。四版出口 TypeScript 5.9 strict/noEmit 通过。
