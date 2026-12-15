---
card_id: PP_024
title: 师生比与课内排期规则
target_role: designer
category: 03_pedagogical_patterns
scenarios:
- exam
- skill
- paper
- general
mastery_level:
- apply
source: Nickow et al. 2020, delivery characteristics 节（1:1最大；1:3在2-5年级表现好；during-school>after-school）
source_type: original
tags:
- ratio
- scheduling
- in-school
index_summary: 1:1效应最大，规模受限时1:3仍可；辅导嵌入课内优于课后
---

## 师生比与课内排期规则

### 1. 触发与适用边界（IF）
- **触发条件**：设计辅导产品的服务形态（1对1/小组）、排课时段（课内/课后）时。
- **失效/退出边界**：1对1 AI 场景天然满足 1:1；小组形态用于成本约束场景。

### 2. 完整操作指南（THEN）
1. 师生比：**1:1 效应最大**；比例高于1:1统计上相近，其中 **1:3 在 2-5 年级表现突出**——成本受限时按 1:3 封顶；1:6 以上不再称辅导。
2. 排期：**课内（during-school）优于课后**（各年级一致）——AI 辅导排进学习者的"正式学习时段"（晚自习/工作学习块），而非仅作课外补充。
3. 收口：产品方案里写明比例与时段决策的依据；harness 排课时优先占用正式学习时段。

### 3. 禁止反模式（DON'T）
- 用"大班直播+答疑"冒充辅导（比例远超1:3）。
- 把辅导全部排到课后深夜（课内时段被浪费）。
- 比例上升的同时不调整互动密度预期。

### 4. 对话/执行示范（Good vs Bad）
- **Bad**（产品）："1位名师对200人直播，课后留30分钟答疑，效果等同1对1。"
- **Good**（产品）："标准版1对1；家庭版支持1名助教对3名学习者轮转（2-5年级证据支持）。时段排布：优先嵌入用户固定学习块（课内/班内），课后时段作为补位。"
