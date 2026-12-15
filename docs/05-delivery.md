# 实施路线、复用清单与验收

**v0.1–v0.5 本机交付（2026-12-14）。** 可执行入口见 [README](../README.md)，联调范围和遗留项见[宿主记录](../runtime/PROGRESS.md)。下文资产清单记录准备期基线。[分工与启动顺序](../team/README.md)

## 每个阶段交一个能使用的版本

v0.2 起采用[全本地协作](../team/README.md)，[四版任务与验收](../team/local/roadmap.md)给出分工和通过条件。下方资产清单仅描述准备期，云端交接已经结束。

| 阶段 | 用户得到什么 | 放行的关键证据 |
| --- | --- | --- |
| 1 · 从一个问题开始 | Windows 内嵌 Pi、自由与项目对话、文件工作区、权限、主模型流式应答、基本原文和白板、小Z及教学问答 | 不建课问到原文；第 3 页选段、引用、板书、辨析、返回全程可操作；无模型时不伪造回答；重开保留进度；给出可运行桌面包 |
| 2 · 读懂一组材料 | PDF 按页／框选、资料处理深度、命题和论文卡、混合检索、跨文献比较 | 中文问题换顺序不退回第一篇；ReKV 与 MuKV 各有直接证据；区分摘要、图表、正文；用户能纠正或指定深读 |
| 3 · 走一条自己的路线 | 任务图、教学组合、个体认知、证据与复习 | 从科研切到反讲或短课再返回；跳过不等于掌握；自述不写正式掌握；无需强制评课才能自由问答 |
| 4 · 持续研究 | 受托后台教研、按需并行助手、问题演化、实验和通知 | 改变目标、暂停、恢复、退出再开，不重复副作用；阅读进度可信；有依据地展示观点如何改变 |
| 5 · 长期记忆与知识演化 | 记忆中心、改判时间线、记忆更正撤回、跨领域隔离、开放文件与 Prompt/Skill 定制 | 能还原改判依据；撤回后重建不再召回；换环境仍可读。外部 Agent 和开发者扩展另列待办 |

前两级自定义（自然语言、Prompt／Skill）属于产品内能力，先保留可配置片段与自然语言入口；完整开发者插件、依赖外部 Agent、专用跨 Agent API、常驻追踪服务、云同步、多用户和移动端不塞进首版。首版不做模型自动择优、费用估算、复杂数据分级、任意电脑代操。个别通用操作只用已有工具尽力支持。

## 准备期已能复用的内容

来源是 D:\LearnHarness-Classic 在 2026-12-14 的本地工作树，分支 fix/p2-classic-release，HEAD 1d56d86c78f58f392c609859e4adc7244cfa4eee。工作树含未提交内容，不能把 HEAD 当成所有文件的实际版本。新目录使用独立拷贝，不经链接写回。

| Parallax 位置 | 来源、修改与可用范围 |
| --- | --- |
| [教学卡片](../knowledge-base/MANIFEST.yaml) | Classic knowledge-base/ 八类 250 张卡、CONFLICT_PRIORITY.md、GLOSSARY.md。原校验发现 RU_034、RU_035 的 index_summary 分别 63、64 字，超过 60；仅在新副本缩写两条索引摘要，正文和判读门槛不变，重建 MANIFEST。没有迁入历史去重日志与 ID 映射 |
| [校验器](../tools/validate_kb.py)与[索引重建器](../tools/rebuild_manifest.py) | 同名原脚本。初始 250 张、0 问题、86 条原有长度提醒。卡片变更先核对正文、运行校验和重建；不要修订旧仓库 |
| [20 段标注对话](../eval-sets/golden_tutor_dialogues.jsonl) | 同名文件原样保留：12 MRBench、5 Bridge、2 MathDial、1 TutorBench。只有 MRBench 按八维检查，其他保留来源自己的字段。资产检查不等于评课模型跑分 |
| [五份旧角色 Prompt](../reuse/classic/prompts/)和[四份旧 Schema](../reuse/classic/schemas/) | 取自 skills/*.md 和 schemas/*.json，teacher.md 与 learner_state.schema.json 含原工作树修改。只读参考，不被 Pi 自动发现；对照提取教学原则、评估引文及界面事件，不绑定旧的线性蓝图 |
| [验算内核](../reuse/classic_math/) | 原 src/harness/_math_engine.py、_math_process.py（当时未跟踪）；保留受限语法和子进程超时。检查沿用 tests/test_tools_math.py 的求根例。尚未连接 Pi，接入时保留 tools_math.py 的输入约束，不能把内部计算函数当通用执行器 |
| [前端单元与示范课](../reuse/classic-web/README.md) | 节拍、数学排版、课堂输入、白板状态、概念图、知识图布局、指针、主题和 5 份原测试。具体裁剪见复用包，23 项行为测试通过。React 组件尚待安装 UI 依赖、接线和实机渲染 |
| [视觉基线](../team/visual/README.md) | 保留本机现有雾蓝截图作人工对照。未导入人物模型、第三方运行时、完整旧舞台或任何用户论文 |

Classic 根目录未见覆盖全部内容的统一公开许可。素材、数据集与既有协作源码各有来源；当前用途为本机开发准备，对外发布前逐项确认再分发条件。云端交接采用独立的合成例子。

## 下一位实现者先查这些旧入口

| 需求 | Classic 的可复用依据 | 不应继续沿用的前提 |
| --- | --- | --- |
| 模型会话 | src/harness/runtime.py、projection.py、context_window.py、storage/ | 自由对话不需先走 intake 或 compile_lesson；Pi 已提供的会话循环不要再写一遍 |
| 教学判断 | src/agents/{teacher,designer,assessor,memory_consolidator}.py、src/harness/gates.py | 不强制每次问答过全部角色；教师判断与正式掌握分开 |
| 文件和证据 | src/grounding/{document_store,pdf_vision}.py、src/harness/tools_research.py、src/api/routes_pdf.py | 保留锚点、逐页续读、图像定位和版本；去掉未命中即退回第一份材料的假相关性 |
| 路线与认知 | src/harness/{course_workspace,state_machine,lesson_recall}.py、web/src/components/classroom/TeachingRoadmapPanel.tsx | 不从节点序号推断前面已完成，不让评估失败阻断无关工作 |
| 舞台与角色 | web/src/theme/AvatarRenderer.tsx、web/src/components/classroom/GalgameStageView.tsx、docs/LIVE2D_ASSET_SPEC.md | 先核对素材来源、字体与引擎声明，复用现有小Z，按新事件接线 |
| Windows | tools/glm_flash_launcher.py、tools/build_glm_flash.py、tests/test_webview_host.py | 借鉴窗口、关闭与本地路径处理；不打包旧配置、旧私有数据库或旧产品标识 |

**验收说明。** 准备期检查只覆盖[根目录检查命令](../README.md)实际输出。后续修改教学 Prompt 或 Skill 时，先做对应模拟学生或 Golden 行为回归；真实延迟、召回质量、评估可信度和 Windows 可用性必须以新版本的实际结果为准。不要为了通过测试把真实课堂换成回放。
