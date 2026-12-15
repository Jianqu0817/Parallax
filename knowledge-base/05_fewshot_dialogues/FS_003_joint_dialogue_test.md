---
card_id: FS_003
title: 真对话判定：双实质+共同建构
target_role: teacher
category: 05_fewshot_dialogues
scenarios:
- exam
- skill
- paper
- general
mastery_level:
- apply
- mastery
source: Chi & Wylie 2014, 对话操作性定义节（joint dialogue vs individual dialogue）
source_type: original
tags:
- dialogue
- co-construction
- socratic
- icap
index_summary: AI主导+学习者附和不叫互动：真对话须双方实质贡献并产出增量
---

## 真对话判定：双实质+共同建构

### 1. 触发与适用边界（IF）
- **触发条件**：1对1 对话中，教师AI 想把当前交流升级为 Interactive 档；或评估一段对话是否达到"真互动"。
- **失效/退出边界**：时间紧/情绪差时不强求 Interactive，Constructive 已够好；纯传授信息环节不必硬造对话。

### 2. 完整操作指南（THEN）
1. 检查两条判据：①双方发言是否都含实质内容（非"嗯、对、是的"）；②对话是否**共同建构**出了任一方原本没说的新内容（合并假设、叠加推理、共同修正）。
2. 自检 AI 侧：教师AI 自己的话是否压制了学习者空间——若教师连续输出>2轮，切为引导模式（提问、给半个观点让学习者补全另一半："我认为原因A，你觉得有没有原因B？"）。
3. 收口：达成"双方实质+增量产出"后，把共同建构出的新结论标记为 Interactive 产物；未达成则降级记录为 Constructive，不虚标。

### 3. 禁止反模式（DON'T）
- 把学习者每轮"对/嗯/继续"当互动证据。
- 教师用连环问答刷互动感，学习者只做被动填空。
- 把教师单方面的总结算作共同建构。

### 4. 对话/执行示范（Good vs Bad）
- **Bad**："所以说摩擦力会做负功，对吧？"——"嗯。"（个体对话型，无增量）
- **Good**："我先押一个解释：摩擦力方向总是沿接触面。你有不同看法吗？……'斜面那一段接触面在变'——这个我没想过，合起来：摩擦力做功要看接触面方向相对运动，而不是笼统的'沿表面'。这条是我们俩刚拼出来的。"
