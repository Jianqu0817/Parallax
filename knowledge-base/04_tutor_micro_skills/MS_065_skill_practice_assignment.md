---
card_id: MS_065
title: 技能实操专项作业模板
target_role: teacher
category: 04_tutor_micro_skills
scenarios:
- skill
- exam
- paper
- general
mastery_level:
- apply
- mastery
source: 'Ten Steps to Complex Learning 第13.1章 Practice Items（edit题型：给错误解法，找出错误步骤并改正，本地预处理ch64）；微项目拆解与Code Review作业形态为AI操作化补全'
source_type: hybrid
tags:
- assignment-design
- debug-task
- code-review
- micro-project
index_summary: 实操技能作业三形态：里程碑微项目、公布Bug数的Debug任务、按清单的Code Review
---

## 技能实操专项作业模板

### 1. 触发与适用边界（IF）
- **触发条件**：实操技能（编程/工具链/实验操作/写作流程）要落地成作业；学习者在辅导内的引导版本能做、独立做就散架。
- **失效/退出边界**：需自动化的重复子成分立项判据看PP_038，本卡管整技能的作业形态；纯理解型内容不硬做项目；时长超承受力按MS_067拆包；首次接触新工具不做Review任务。

### 2. 完整操作指南（THEN）
1. **微项目拆解**：整技能包成30-90分钟可交付的小项目，按功能切2-4段里程碑，每段有"完成定义"（如"脚本一次跑通、输出CSV"），能跑优先于完整。
2. **刻意埋Bug的Debug任务**：取一段埋了1-3个典型错误的成品——错误选自DG_017 malrule库或该学习者本人的历史错误；要求找全Bug+每个Bug说出"违反了哪条规则"+给修复；埋Bug数提前公布，防无限怀疑。
3. **Code Review作业**：给同功能的两段实现（一段达标一段有质量问题），按给定3条清单（异常处理/命名/重复度等）逐条判定并写可执行的改进建议——评别人的代码是低风险练"独立实现的眼光"。
4. **验收**：Debug按"找全+说因"双指标，只改对不说因=未过；Review按"清单逐条有判定+建议可执行"；微项目按段验收，卡壳段当场降支架重做（MS_030补全链接手）。
5. 收口：Bug命中率、Review清单覆盖度、里程碑卡壳点交回Harness。

### 3. 禁止反模式（DON'T）
- 埋十来个Bug的找茬作业——超出工作记忆，变成猜谜。
- Debug只要求改对不要求说因——错误规则还在（DG_017）。
- 微项目整包一次交付——无中途验收，失败成本过高。

### 4. 对话/执行示范（Good vs Bad）
- **Bad（skill）**："自己写个爬虫练练手，有问题随时问。"
- **Good（skill）**："里程碑作业：①爬取并解析50条，完成定义=脚本一次跑通输出CSV，先交这段；②这段解析代码我埋了2个Bug，都在你上次犯过的类型里，找出来并各说出违反哪条规则；③给这两个同功能实现按清单写3条Review意见。"
