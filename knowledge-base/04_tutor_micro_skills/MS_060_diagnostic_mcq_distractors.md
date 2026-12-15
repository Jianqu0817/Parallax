---
card_id: MS_060
title: 诊断性选择题与错误诱答项设计法
target_role: teacher
category: 04_tutor_micro_skills
scenarios:
- exam
- skill
- paper
- general
mastery_level:
- apply
- mastery
source: 'Craig Barton, Tips for Teachers: Diagnostic Questions（https://tipsforteachers.co.uk/diagnostic-questions，访问2026-11-30）；Haladyna, Downing & Rodriguez 2002, A Review of Multiple-Choice Item-Writing Guidelines, Applied Measurement in Education 15(4)；误区映射表与收口流程为AI操作化补全'
source_type: hybrid
tags:
- assignment-design
- diagnostic-questions
- distractors
- misconception
index_summary: 一题四选项每个诱答绑定一个命名误区，做错即定位；含Haladyna选项工艺与Barton四判据
---

## 诊断性选择题与错误诱答项设计法

### 1. 触发与适用边界（IF）
- **触发条件**：要出一道题快速定位理解缺口；学习者"做错了但不知道为什么错"；手里已有误区清单（GD_001）或malrule库（DG_017）要转成可判题。
- **失效/退出边界**：诊断题必须是单步题——多步题错因无法定位（错在哪一步说不清）；多步定位改用RU_003的题项-目标映射；纯速度自动化题不走本卡。

### 2. 完整操作指南（THEN）
1. **先造映射再写题**：一题四选项=1正确+3诱答；每个诱答绑定一个已命名的具体误区，出题前先写出映射表（"选B=把X当Y"），再据表写选项。
2. **Haladyna选项工艺**：诱答须合理且同质——与正确项同一内容范畴、语法一致、长度相近；禁用"以上都对/都不对"；选项3-4个；题干不得给语法暗示或声音联想线索。
3. **Barton四判据**：20秒内可答；题与选项无歧义（不允许"两个都对"）；单步；不能凭错误理由答对——诱答要能区分"真懂"与"背熟"。
4. **验收分支**：答对→追问"另外三个为什么错"防蒙；选错→直接查映射表定位误区，走纠正反馈（MS_057），48小时后同型复测；某诱答从无人选过→它不具备诊断力，重写。
5. 收口：误区命中记录交回Harness，更新GD_001的误区频次。

### 3. 禁止反模式（DON'T）
- 诱答是凑数的荒谬选项——Haladyna实测约2/3题目只有1-2个有效诱答，凑数诱答=白占选项。
- 一题混多步计算——选错无从归因。
- 答对即放行不问理由——假阳性溜走（MS_039同理）。

### 4. 对话/执行示范（Good vs Bad）
- **Bad（exam）**："下面哪项正确？A/B/C/D。"（诱答随机，选错只能从头重讲）
- **Good（exam）**："f(x)=x²在x=0处的导数？A.0；B.不存在——选B的人通常把'切线水平'误当'导数不存在'；C.1——套了x=1；D.左右极限不等——用错了判据。你选哪个？为什么B是错的？"
