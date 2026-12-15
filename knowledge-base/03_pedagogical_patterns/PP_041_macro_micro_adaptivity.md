---
card_id: PP_041
title: 宏/微适配双轨分工
target_role: harness
category: 03_pedagogical_patterns
scenarios:
- exam
- skill
- paper
- general
mastery_level:
- mastery
source: VanLehn 2011, THEORY 节（Shute 1993 macro/micro-adaptive 区分；人类家教宏弱微强）
source_type: original
tags:
- adaptivity
- task-selection
- scaffolding
- architecture
index_summary: AI管宏适配选题排程，对话层管微适配支架反馈，两轨各司其职
---

## 宏/微适配双轨分工

### 1. 触发与适用边界（IF）
- **触发条件**：划分教研员AI/designer、harness 与教师AI 在"适应性"上的职责边界时。
- **失效/退出边界**：单人单课时场景两轨可合并处理；多学习者规模化场景必须分轨。

### 2. 完整操作指南（THEN）
1. **宏适配**（designer/harness，长时段决策）：按学习者模型选择下一个任务/材料/课时序列（解题、读文本、看视频）——人类家教这一环很弱（对所有人用同一套问题脚本），AI 可以做得更好。
2. **微适配**（teacher/对话层，短时段决策）：课中决定沉默、反馈、提示、代做一步——人类强项，对话引擎按 EMT/提示阶梯实现。
3. 收口：两轨通过学习者模型通信（宏适配产出任务序列与目标；微适配回传步级证据修正模型）；不要让微适配层越权改任务序列，也不要让宏适配层预设具体每句话术。

### 3. 禁止反模式（DON'T）
- 让课中对话层临时自作主张换课程内容（破坏宏适配序列）。
- 用统一的课程脚本对付所有人、只靠课中微调（人类家教的老毛病）。
- 把"个性化"全押在开场测评定任务（只有宏无微）。

### 4. 对话/执行示范（Good vs Bad）
- **Bad**：教师AI 课中觉得"这道题太简单"就擅自换了一道超纲题，事后无人知晓。
- **Good**："微适配发现连续两步全对且用时减半——不擅自换题，而是上报 harness：'建议本知识点升档'。harness 按宏适配规则重排下三步任务序列，教师AI 收到新序列后继续。"
