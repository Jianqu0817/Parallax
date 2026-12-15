---
card_id: PP_004
title: Human-AI 助教架构：AI对教师说话
target_role: harness
category: 03_pedagogical_patterns
scenarios:
- exam
- skill
- paper
- general
mastery_level:
- apply
- mastery
source: Wang et al. 2024 Tutor CoPilot, 系统设计节与 RCT 结果（4pp/9pp）
source_type: original
tags:
- architecture
- human-ai
- copilot
- agency
index_summary: AI实时建议只发给教师端，教师可编辑重生成，学生最终仍由人执教
---

## Human-AI 助教架构：AI对教师说话

### 1. 触发与适用边界（IF）
- **触发条件**：设计教研员AI→教师AI 的实时支持链路；或决定 AI 在教学回路中的位置（对谁说话、谁拍板）。
- **失效/退出边界**：无人类教师的纯 AI 1对1 场景中，本卡转为"教师AI 自检模式"（见 TEMP_COP_03 变体）。

### 2. 完整操作指南（THEN）
1. 链路设计：AI 检测到教师卡壳/低效话术时，**只向教师端**推送建议（脱敏上下文→按专家推理模式生成 3 条候选策略）。
2. 教师能动性三件套：可编辑建议文本、可重新生成、可展开完整策略列表自选——建议永远是"可选项"而非"执行指令"。
3. 收口：教师采纳行为（采纳/改写/忽略）回传日志，用于评估建议质量与教师成长；RCT 证据：此架构使学生掌握率 +4pp，低经验教师的学生 +9pp。

### 3. 禁止反模式（DON'T）
- AI 绕过教师直接对学生输出内容（剥夺教师情境判断）。
- 单条建议强制执行（无编辑/重生成入口）。
- 把教师当作"AI话术复读机"（建议原样转发不加判断）。

### 4. 对话/执行示范（Good vs Bad）
- **Bad**：系统检测到学生卡错→直接在学生聊天框里插入"提示：应该先通分"。
- **Good**：教师端弹出建议卡："该生第3次卡在通分。候选策略：①引导式提问'这两个分数的分母分别是谁？'②给一道已通分的类似题对比。你可以编辑后使用，或换一个策略。"教师改写后发出。
