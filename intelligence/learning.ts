import type { Coach, RouteNode, AbilityRecord } from "../contracts/v03.ts";
import { composeLesson, suggestRoute } from "../pedagogy/index.ts";
import type { Difficulty } from "../pedagogy/cards.ts";
export { judgeEvidence } from "../pedagogy/assessment.ts";

// No cross-topic inference from the last assessment in the conversation.
// A completed or skipped node is bypassed for planning only.
function readiness(node: RouteNode, records: AbilityRecord[]) {
  if (node.status === "skipped" || node.status === "done") {
    return { readiness: "bypassed" as const, reason: "已选择跳过或完成，按当前进度继续。" };
  }
  const relevant = records.filter(entry => entry.goal === node.title);
  if (relevant.some(entry => entry.status === "counter")) {
    return { readiness: "counterevidence" as const, reason: "相关表现存在反证，先核对适用条件。" };
  }
  if (relevant.some(entry => entry.status === "assisted")) {
    return { readiness: "assisted" as const, reason: "有提示后完成的记录，尚缺独立迁移证据。" };
  }
  return { readiness: "unknown" as const, reason: "当前步骤有此依赖，先信任自述；不熟悉才建议短课。" };
}

export const coach: Coach = ({ turn, route, availableCards }) => {
  const { activity, intent, ownReasoning, action, helpCeiling } = turn;
  const quiet = activity === "read" || activity === "discuss" || activity === "custom" ||
    (activity === "auto" && turn.selection && !intent);
  const opening = (intent === "explore" || activity === "research") && ownReasoning !== "shared";
  if (quiet || opening || intent === "direct" || action === "delegate" || (helpCeiling ?? 4) < 3 ||
      activity === "teach_back" || activity === "socratic") {
    return { instruction: "", cards: [] };
  }
  const current = route.nodes.find(node => node.id === route.current);
  // Snapshot order is newest first (services/learning). A fresh performance
  // can change the next review, but cannot erase the old answer or transfer
  // between abilities.
  const seen = new Set<string>();
  const active = route.evidence.filter(entry => {
    if (entry.conversationId !== turn.conversationId || !entry.quote.trim() ||
        !["supported","assisted","counter"].includes(entry.status)) return false;
    const dimension = JSON.stringify([entry.goal, entry.ability]);
    if (seen.has(dimension)) return false;
    seen.add(dimension);
    return true;
  });
  const difficulties: Difficulty[] = [];
  const instructions: string[] = [];
  let suggestion;
  let review;
  if (current) {
    const graph = route.nodes.map(node => ({ ...node, ...readiness(node, active) }));
    const path = suggestRoute(current.id, graph, current.branchFrom);
    const first = path.steps[0];
    if (path.next === "clarify") {
      review = path.gaps.join("；");
    } else if (first && !route.proposal && activity === "lesson") {
      const title = "先备核对：" + first.title;
      const decision = route.history.find(event => event.title === title &&
        (event.action === "accept" || event.action === "reject"));
      if (decision?.action !== "reject") {
        suggestion = {
          title, reason: first.reason,
          steps: [...path.steps.map(step => step.title), "返回：" + current.title],
        };
        instructions.push("只建议核对当前必要先备；学生已会就跳过，不自动重排路线。");
        difficulties.push("prerequisite");
      }
    }
    if (current.branchFrom) {
      instructions.push("短课只补当前断点，够用或叫停就返回，不将返回点当作先备。");
      difficulties.push("transfer");
    }
    const here = active.filter(entry => entry.goal === current.title);
    if (here.some(entry => entry.status === "counter")) {
      difficulties.push("misconception");
      review = "有待核反证：只核对该次作答涉及的条件，不推断稳定能力。";
    } else if (here.some(entry => entry.status === "assisted")) {
      difficulties.push("transfer");
      review = "此前借助提示完成，换个情境撤去提示再看。";
    } else if (here.some(entry => entry.status === "supported")) {
      difficulties.push("review");
      review = "后续在同一能力上间隔复现，不以单次答对推断全面掌握。";
    }
  }
  if (activity === "diagnose" && ownReasoning === "shared") difficulties.push("boundary");
  if (activity === "practice" && ownReasoning === "shared" && helpCeiling === 3) difficulties.push("stuck");
  const lesson = composeLesson({
    activity, action, intent: intent ?? "unspecified", ownReasoning: ownReasoning ?? "not_shared", helpCeiling,
  }, { goal: current?.title ?? "", task: current?.id ?? "", returnTo: current?.branchFrom, difficulties });
  const cards = lesson.cards.filter(card => availableCards.some(entry => entry.id === card.id));
  if (cards.length) {
    instructions.push("仅在与本轮请求、帮助上限相符时参考：", ...cards.map(card => card.instruction));
  }
  return { instruction: instructions.join(""), cards: cards.map(card => card.id), suggestion, review };
};
