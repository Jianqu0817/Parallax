import type { Help } from "../contracts/v0.ts";

// 始终指向对话中的原话，片段本身不接收或重写学生文本。
const claim = "保留学生原话和量词，另标复述，不用改述替换原命题。";
const dispute = "区分术语、事实与推理分歧，给出独立判断和首个争点。";
const source = "按版本和位置核对原文，区分引文与推断；缺出处就标待核。";
const counterexample = "按需尝试最强反例，说明它否定的范围。";
const experiment = "仍有分歧时设计判别实验，固定对照条件，写明哪种结果支持哪一方。";
const revision = "依新证据修正或悬置，保留未决条件。学生可补证、改判或保留异议，由学生决定是否修订。";

export function dialectica(level: Help): string {
  if (level === 0) return "";
  if (level === 1) return claim;
  if (level === 2) return claim + "仅就一个分歧追问条件或原文依据。";
  if (level === 3) return claim + "只给首个争点的一条核对线索。";
  return claim + dispute + source + counterexample + experiment + revision;
}
