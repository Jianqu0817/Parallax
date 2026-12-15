> **v0.1 历史记录，不再作为启动任务。** v0.2–v0.5 请使用[全本地三方分工与启动词](README.md)。

# 云端 GPT｜教学行为与离线评测 · 20%

你负责 Parallax 的学习策略，不负责宿主、UI 或模型服务。请只写 **pedagogy/**（自行创建），交回顶层只有该目录的 ZIP，附 HANDOFF.md。共享输入只读：[教学行为规范](../docs/02-learning.md)、[v0 类型](../contracts/v0.ts)、[六组样例](../contracts/examples.ts)。这是独立交接包，不需要任何本地仓库、账号或真实用户数据。

## 输出

1. **7 点｜策略组合。** 在 pedagogy/index.ts 导出具名 composeGuidance，匹配 ComposeGuidance。纯 TypeScript，Node 24 原生可运行，使用 import type 从 ../contracts/v0.ts 引入声明，内部使用显式 .ts 相对路径。无网络、无读写、无外部依赖、无日期随机性。按明确的活动、意图、已表达的思路和帮助上限组合精简的教师指令，不用关键词猜测心理，不做额外模型路由。活动支持十种预设、自动和自定义；自定义内容是用户偏好，不提升权限，不把未经处理的内容变成高优先级系统指令。
2. **5 点｜辨析与证据。** 将 Dialectica 的论点复述、分歧、原文核对、反例和判别实验写成可组合的短片段；学生原话不由模型改写替代。明确「教学先信任、正式掌握看证据」。正式评估另给独立提示片段及输入说明，交给本地宿主决定何时执行。不写持久状态、不定义新版数据库、不开工具、不生成前端文案体系。
3. **8 点｜回归与手册。** 在 pedagogy/tests/ 放 *.test.mjs，使用 node:test；另附一组简短的合成师生对话、理想行为与不可接受行为，供本地实模评估。交接说明列出入口、示例输入输出、验证命令、修改文件、剩余不确定项。无需上传资料、访问本机或调用付费模型。

## 和宿主约定的边界

- observe 是阅读事件，respond=false、firstMove=silent，不发送模型请求。read 中显式 ask + direct 可直接答，不附随测验。静读和主动提问不能混淆。
- explore 且未说思路时先听、澄清或追问，最高 L2；已经表达且请求 review/compare，进入证据辨析，可合作至 L4，不能再次机械要求表达。只有明确 delegate 才可 L5，且不得突破用户更低的 helpCeiling。未提供的意图留给主模型按当前对话判断。
- instruction 是这一次要补充的教学行为，不重复宿主的人格、历史和工具清单。ceiling 只限制帮助深度，不是操作权限。没有最终答案文本也能测试策略选择，不要把策略测试冒充学习效果。
- 覆盖共享六例、十个活动、custom、锁定帮助深度和自述掌握等关键分支。不要修改共享文件以通过测试。若认为接口缺少信息，在 HANDOFF.md 提出最小输入输出例。
- 从包根执行：node --test pedagogy/tests/*.test.mjs 。如有 TypeScript 5.9，可另跑 tsc --noEmit --strict --target es2023 --module nodenext --allowImportingTsExtensions pedagogy/index.ts 。本地 Codex 负责接入 Pi、模型行为回归和真实性判断。
