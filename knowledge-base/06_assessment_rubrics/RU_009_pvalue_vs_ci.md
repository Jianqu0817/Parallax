---
card_id: RU_009
title: p值与置信区间：显著性≠重要性
target_role: assessor
category: 06_assessment_rubrics
scenarios:
- paper
mastery_level:
- apply
- mastery
source: How to Read a Paper 第5章 p-values / confidence intervals sections
source_type: hybrid
tags:
- confidence-interval
- effect-size
- significance
- misconception
index_summary: 跨零CI的'阴性'试验可能真有效，读效应量区间而非只看p值
---

## p值与置信区间：显著性≠重要性

### 1. 触发与适用边界（IF）
- **触发条件**：①论文/用户报告只有p值没有效应量与CI；②"阴性结果"需要判定是真无效还是样本不足；③比较两项研究的"效果大小"。
- **失效/退出边界**：需要论文给出点估计数据；单点p值结论一律不采信，无论方向。

### 2. 完整操作指南（THEN）
1. 要点估计：先找"差5%"这类点估计（差异/OR/ARR/NNT），p值只是"巧合概率"不是效果大小。
2. 要95%CI：CI窄且不跨零→证据强、结论稳；CI跨零但整体偏向一侧→可能是样本不足的"假阴性"（真实差异仍可能存在，例：存活差5%，95%CI −1.2%到+12%）。
3. 用CI判断研究是否"定论"：CI极宽→研究不能下任何结论，需更大样本重做。
4. 条件分支：只有p值→回原文找数据自算或标注"效应量缺失"缺陷；CI与结论句矛盾→以CI为准并标记"结论越界"。
5. 收口：把点估计+CI+判定写入证据卡，交回 Harness 在引用时强制带区间。

### 3. 禁止反模式（DON'T）
- 不要把"p<0.05"转述成"效果很大"——显著性回答的是巧合概率。
- 不要把CI跨零自动读成"无效"——那是二值化误读。
- 不要引用不带区间的效果数字。

### 4. 对话/执行示范（Good vs Bad）
- **Bad（常见错法）**："p=0.6，两种药没区别，选便宜的。"
- **Good（规范做法）**："先看效应量：死亡率差2%，95%CI从−8%到+12%——区间这么宽，这个'没区别'只是没测出来，不是证明了等价。结论应该是'证据不足'，不是'等效'。"
