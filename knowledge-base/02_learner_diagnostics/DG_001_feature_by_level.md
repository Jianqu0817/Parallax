---
card_id: DG_001
title: 按学习者水平配对话功能
target_role: harness
category: 02_learner_diagnostics
scenarios:
- exam
- skill
- paper
- general
mastery_level:
- mastery
source: Nye, Graesser & Hu 2014, Table 5 Effectiveness of tutoring features on different
  learners
source_type: original
tags:
- personalization
- affect
- learner-model
- feature-selection
index_summary: 低知识者配情感支持与代理对话，高知识者上交互模拟，功能按水平路由
---

## 按学习者水平配对话功能

### 1. 触发与适用边界（IF）
- **触发条件**：harness 为一次课/一段课程配置可用的教学功能（情感适配、代理示范、模拟、EMT对话等）时。
- **失效/退出边界**：学习者水平为知识点级判断，不是全局标签；功能效果证据来自低知识=初学者背景的研究。

### 2. 完整操作指南（THEN）
1. 依据学习者模型路由功能：**低知识**→开启情感敏感支持（+）与代理示范对话/看AI导师与AI学生对话（++，相当于对话版样例）；**高知识**→交互模拟（+）更有效，代理对话仅普通收益；EMT对话与深推理问题对**两类都有效**，作为默认功能常开。
2. 幽默/shakeup 型情绪风格对低知识者无效（~）——低知识者用支持型（supportive）风格。
3. 收口：功能配置写入会话参数；课后按学习者水平变化重估路由（低→高时撤情感支持强度、加模拟）。

### 3. 禁止反模式（DON'T）
- 对全体学习者开同一套功能（个性化缺位）。
- 对低知识者用激进幽默风格。
- 水平变了不重估功能配置。

### 4. 对话/执行示范（Good vs Bad）
- **Bad**（会话配置）："所有用户统一：标准EMT对话+幽默风格+3D模拟实验室。"
- **Good**（会话配置）："该生本主题水平低：开情感支持（supportive风格）+AI示范对话录像；EMT对话常开；模拟暂关。两周后水平升到中档→撤情感支持，开交互模拟。"
