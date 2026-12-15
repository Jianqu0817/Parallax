import type { LearningInput, Turn, TurnEvent } from "./v0.ts";

// 全部为合成示例，不是实际论文或模型测量。
export const pageText = "本例在请求进入计算队列之后开始计时。表 3 的服务时间不含排队等待。";
export const turn: Turn = {
  turnId: "t-01", conversationId: "demo-01", scope: { kind: "free" },
  text: "表 3 的服务时间包含排队吗？", activity: "read", action: "ask",
  selection: { resourceId: "demo-paper", revision: "r1", page: 3, quote: "表 3 的服务时间不含排队等待。" },
};
export const events: TurnEvent[] = [
  { turnId: "t-01", seq: 1, type: "delta", text: "不含。这里的服务时间" },
  { turnId: "t-01", seq: 2, type: "delta", text: "不能直接当作端到端延迟。" },
  { turnId: "t-01", seq: 3, type: "source", anchor: turn.selection! },
  { turnId: "t-01", seq: 4, type: "board", blockId: "latency", markdown: "本例：总耗时 = 排队时间 + 服务时间" },
  { turnId: "t-01", seq: 5, type: "end", status: "completed" },
];
export const learningCases: Record<string, LearningInput> = {
  quiet: { activity: "read", action: "observe", intent: "unspecified", ownReasoning: "not_shared" },
  ask: { activity: "read", action: "ask", intent: "direct", ownReasoning: "not_shared" },
  idea: { activity: "research", action: "ask", intent: "explore", ownReasoning: "not_shared" },
  compare: { activity: "research", action: "compare", intent: "review", ownReasoning: "shared" },
  hintOnly: { activity: "practice", action: "ask", intent: "explore", ownReasoning: "shared", helpCeiling: 3 },
  explicit: { activity: "experiment", action: "delegate", intent: "direct", ownReasoning: "shared" },
};
