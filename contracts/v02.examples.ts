import type { RetrievalInput, SearchResult } from "./v02.ts";
const a = { resourceId: "a", revision: "r1" };
const b = { resourceId: "b", revision: "r1" };
export const comparison: RetrievalInput = {
  query: "哪篇降低了端到端延迟？", sources: [a, b],
  blocks: [
    { ...a, title: "Alpha", page: 3, text: "On GPU A, service time excludes queueing." },
    { ...b, title: "Beta", page: 5, text: "On GPU B, end-to-end latency includes queueing." },
  ],
};
export const success: SearchResult = {
  evidence: comparison.blocks.map(({ resourceId, revision, page, text }) => ({
    anchor: { resourceId, revision, page, quote: text }, reason: "测量口径", score: 1, kind: "body",
  })), gaps: [], limitations: ["硬件、计时口径不同，不能直接比较。"],
};
export const restricted: SearchResult = {
  evidence: success.evidence.slice(0, 1), gaps: [{ ...b, reason: "当前范围无可用原文" }], limitations: ["缺少直接证据"],
};
