import type { Guidance, LearningInput } from "../contracts/v0.ts";

// Compact adaptations of knowledge-base/<category>/<card_id>_*.md. Restrict
// selection to reported difficulties, not a guess from the student's wording.
const strategies = {
  prerequisite: ["GD_002", "只取下一步实际依赖的先备。若自述不熟，围绕缺口补一个小例子，够用即止。"],
  overload: ["MS_073", "先拆开相互依赖的量，一次只讲一个关系，再合回原问题。"],
  boundary: ["MS_071", "保持其余条件，只改变一项判据，比较正例和近邻反例。"],
  misconception: ["DG_018", "把疑似误解当待核解释，先区分直觉规则、条件遗漏和表述过强。"],
  transfer: ["FS_015", "换成只保留同一关系的小例子，再把理由映射回原题的量。"],
  stuck: ["FS_001", "只给当前卡点所需的最小提示，等学生尝试，记录给过的线索。"],
  analogy: ["MS_076", "只用已确认熟悉的例子，说明对应关系和至少一处失效条件。"],
  review: ["MC_005", "分次回忆关键关系，先尝试再核对，避免以重读代替提取。"],
} as const;

export type Difficulty = keyof typeof strategies;

export function teachingCards(input: LearningInput, guidance: Guidance, difficulties: readonly Difficulty[]) {
  if (!guidance.respond || input.intent === "direct" || input.action === "delegate" ||
      ["read","discuss","custom"].includes(input.activity) || guidance.ceiling < 3) return [];
  const selected = [];
  for (const difficulty of new Set(difficulties)) {
    if (difficulty === "stuck" && input.activity !== "practice") continue;
    if (difficulty !== "stuck" && guidance.ceiling < 4) continue;
    if (difficulty === "review" && !["practice", "lesson"].includes(input.activity)) continue;
    const [id, instruction] = strategies[difficulty];
    selected.push({ id, instruction });
    if (selected.length === 2) break;
  }
  return selected;
}
