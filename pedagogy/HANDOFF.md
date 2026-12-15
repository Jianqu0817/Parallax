# Parallax v0 教学策略交接

原始交件为 2026-12-14 收到的 `pedagogy.zip`。本地已将 `pedagogy/index.ts` 的具名导出 `composeGuidance` 接到 [Pi 本轮提示](../runtime/prompt.ts)，并接入独立评估提示。同一输入返回相同的教学指令。宿主保留对话、原始请求和权限。

## 调用与返回

```ts
import { composeGuidance } from "./pedagogy/index.ts";

const guidance = composeGuidance({
  activity: "read", action: "ask", intent: "direct", ownReasoning: "not_shared"
});
```

```json
{
  "respond": true,
  "ceiling": 4,
  "firstMove": "answer",
  "instruction": "可共同推演，不代做整项任务。直接回答当前问题，不反问、不附测验。仅回应本次请求，随后恢复静读。教学先信任自述，允许跳过；正式掌握须有可定位的学生作答证据。"
}
```

先检查 `respond`。仅在它为真时把 `instruction` 作为本轮补充。策略中的 `observe` 返回静默；实际翻页只走宿主 readPage，不进入推理。

## 冲突处理和待确认约定

- 静读事件优先。其余动作均取策略上限与用户锁定值的较小者。L0 只听，L1 核对，L2 最多问一个关键条件，L3 一条线索，L4 可以合作。L5 仅限明确委托的内容。任何层级均不授权工具或外部操作。
- `explore + not_shared` 最高 L2，包括同时给出 `delegate` 的冲突输入。已有思路且未要求直答时，`compare` 或 `review` 任一即可进入辨析。比较材料时若未表达个人立场或明确要求直答，直接核对材料的条件和口径。锁定较低时只做允许的部分。单纯探索中，练习默认最高 L3，苏格拉底和反讲默认最高 L2。明确直答优先于这些习惯。
- `firstMove` 无“提示”和“由主模型判断”两个枚举值。L3 普通提示借用 `collaborate`，辨析提示用 `challenge`，以指令约束深度。普通 `ask + unspecified` 在 L4 用 `clarify` 表示有歧义才澄清。主模型看当前对话决定意图，不另行分类。
- `custom` 不匹配固定短语。宿主仅在用户消息保留偏好原文，主模型根据上下文决定怎样表达、在哪里停。偏好不改变层级、动作或权限。
- 工作台可在 Turn 显式传 intent、ownReasoning、helpCeiling；未标明时由活动与动作确定默认值。探索中未标明是否已表达思路时，由同一次主模型请求按上下文选择适用分支。明确委托研究时允许在任务和现有权限内查证，不启用额外工具。
- LearningInput 不接收学生原文。学生说“我会了，跳过”，传 `{activity:"lesson", action:"ask", intent:"unspecified", ownReasoning:"not_shared"}`，得到 `respond=true, ceiling=4, firstMove="clarify"` 和允许跳过的指令。主模型可直接继续，不能据此写入掌握。

## 独立评估

当有真实作答且需判断能力，或用户明确要求正式评价时，宿主可另取 `pedagogy/assessment.ts` 的 `assessmentPrompt`，在同一主模型的干净上下文中单独使用。排除教师自评、预期结论、规划推理和无关历史。以下是合成输入说明，非持久化结构。

| 传入项目 | 示例 |
| --- | --- |
| 目标、能力与判据 | 解释端到端时长，能区分等待和服务并正确合成 |
| 公开题目、条件及所获提示 | 串行等待 4 秒，服务 6 秒，无其他环节，未给提示 |
| 学生原话及稳定位置 | demo / t7 / 第 1 句「总共 10 秒，服务只占 6 秒，之前 4 秒是等待。」 |
| teacherHints | 仅本次作答前最近六轮中匹配的公开答复、板书候选，含 turnId。评估器判断是否实际提供本题关键步骤 |

可接受的判断为“解释能力在此例中有支持，t7 第 1 句区分了两个阶段并正确相加，尚无一般模型推导证据”。若只有“我会了”，应报证据不足。由宿主核实来源、决定是否采纳，片段不触发评测或写回。

评估器按学生新增推理判断帮助程度。讲解后的自构例可支持解释，无需另证迁移。只凭复述、点头或教师原话不登记独立表现。学生无需填提示史。

引文应为学生的连续原话。历史报告的片段数组或省略号可按顺序定位，展示时恢复首尾之间的完整原文；省掉了实际文字则留待核对。评估器引用教师答复或板书时，在 `teacherRefs` 数组逐条填入 `{turnId, kind, quote}`。程序只在本次送评的 `teacherHints` 内核对回合、内容类型和连续原话，核实后将出处附在理由末尾。没有使用这些提示时填空数组。

格式或引文定位失败时，记录为 `status: "pending", verification: "failed"`，不登记能力结论或复习日期。教师提示定位失败仍保留可定位的学生引文，允许原答重新送评。局部推理保留引文与理由，不自动记为通过。见 [公开作答和持久化回归](../checks/learning.test.mjs)。

## 文件与验证

原始交件 13 项离线测试通过。按集成要求调整偏好回归并增加委托研究回归；宿主联调见 [checks/runtime.test.mjs](../checks/runtime.test.mjs)。

| 文件（相对本目录） | 用途 |
| --- | --- |
| `index.ts` | 活动、意图、上限和首步组合 |
| `dialectica.ts` | 复述、分歧、原文、反例、判别实验与修正片段 |
| `assessment.ts` | 独立评估提示 |
| `tests/guidance.test.mjs` | 共享六例、活动与 2,688 组枚举组合等回归 |
| `tests/dialogues.md` | 六组合成师生对话、理想行为和禁例 |
| `HANDOFF.md` | 本交接说明 |

在原包根目录用 Node 24 运行，类型检查可使用 TypeScript 5.9。

```sh
node --test pedagogy/tests/*.test.mjs
tsc --noEmit --strict --target es2023 --module nodenext --allowImportingTsExtensions pedagogy/index.ts pedagogy/assessment.ts
```

离线检查只验证策略选择与提示边界。Pi 接入、零请求实测、实模对话回归和证据真实性由本地宿主验证。没有调用付费模型，也没有测量学习效果。
