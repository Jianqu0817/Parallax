import type { RouteNode } from "../contracts/v03.ts";

// A prerequisite is an input to a task. A return point is navigation, never
// a prerequisite. The caller supplies just the graph for the current goal.
type Readiness = "bypassed" | "known_by_report" | "unfamiliar" | "supported" | "assisted" | "counterevidence" | "unknown";

interface Requirement extends Pick<RouteNode, "id" | "title" | "requires"> {
  readiness: Readiness;
  reason: string;
}

export const routePrompt = [
  "仅在组织目标、出现实质缺口或请求改线时建议路线。保留目标和原任务，不用关键词判断基础。",
  "从当前任务逆推：去掉某先备是否仍能完成这一步？能则不列。列出最小先备、依赖方向、必要性、依据和短课退出判据。",
  "自述会即可跳过，自述没学过可建议短课。既往证据限同一范围和能力；未观察不等于不会，疑似误解给出能区分解释的一个检查。",
  "明确返回哪个任务，保留阅读位置。大改先列影响和理由，等用户采纳；拒绝不改主线。",
].join("");

export function suggestRoute(current: string, graph: readonly Requirement[], returnTo?: string) {
  const nodes = new Map(graph.map(node => [node.id, node]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const skip: string[] = [];
  const gaps: string[] = [];
  const steps: {
    id: string; title: string; requiredBy: string; reason: string;
    action: "branch" | "check" | "review"; exit: string;
  }[] = [];

  function visit(id: string, requiredBy?: string) {
    if (visited.has(id)) return;
    const node = nodes.get(id);
    if (!node) {
      gaps.push("缺少先备说明：" + id);
      return;
    }
    visited.add(id);
    if (requiredBy && ["bypassed", "known_by_report", "supported"].includes(node.readiness)) {
      skip.push(id);
      return;
    }
    // Verify an uncertain link before expanding a whole remedial subtree.
    if (requiredBy && node.readiness !== "unfamiliar") {
      const review = node.readiness === "assisted";
      steps.push({
        id, title: node.title, requiredBy, reason: node.reason,
        action: review ? "review" : "check",
        exit: review ? "换一个同构情境，撤掉已给的提示，观察能否独立完成。" : "先核对一个决定性条件；证据不足不定性。",
      });
      return;
    }
    visiting.add(id);
    for (const dependency of node.requires) {
      if (visiting.has(dependency)) gaps.push("先备循环：" + dependency);
      else visit(dependency, id);
    }
    visiting.delete(id);
    if (requiredBy) steps.push({
      id, title: node.title, requiredBy, reason: node.reason,
      action: "branch", exit: "能将该关系用回原问题，或用户叫停即返回。",
    });
  }
  visit(current);
  const next = gaps.length ? "clarify" : steps[0]?.action ?? (returnTo ? "return" : "continue");
  return { next, steps, skip, gaps, returnTo: steps.length ? current : returnTo };
}
