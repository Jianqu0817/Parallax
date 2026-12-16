import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { estimateContextTokens, estimateMessageTokens, estimateTextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { convertToLlm, shouldCompact } from "@earendil-works/pi-coding-agent";
import { studyPresets } from "../contracts/rc2.ts";

export function studyProfile(name?: string) {
  const preset = studyPresets[name === "study-1m" ? "study-1m" : "study-500k"];
  const scale = preset.contextWindow / studyPresets["study-500k"].contextWindow;
  const reserveTokens = preset.contextWindow / 4;
  return {
    ...preset, reserveTokens,
    keepRecentTokens: 96_000 * scale,
    prepareAt: 320_000 * scale,
    compactAbove: preset.contextWindow - reserveTokens,
  } as const;
}

export const STUDY_PROFILE = studyProfile();

export { estimateTextTokens as estimateText };

// Use the same projection and usage-aware estimator as Pi's output guard.
// The caller has already accounted for any change in temporary material.
export function estimateRequest(messages: readonly AgentMessage[]): number {
  return estimateContextTokens(convertToLlm([...messages])).tokens;
}

// A single turn's removable content excludes usage for the preceding turns.
export function estimateContent(messages: AgentMessage[]): number {
  return convertToLlm(messages).reduce((total,message)=>total+estimateMessageTokens(message),0);
}

export function budgetStage(tokens: number, profile = STUDY_PROFILE): "normal" | "prepare" | "compact" {
  if (shouldCompact(tokens, profile.contextWindow, {enabled:true, reserveTokens:profile.reserveTokens, keepRecentTokens:profile.keepRecentTokens})) return "compact";
  return tokens >= profile.prepareAt ? "prepare" : "normal";
}

type ToolResult = Extract<AgentMessage, { role: "toolResult" }>;

// Library tools return JSON. Keep their exact edition/page references, not a
// prefix of a table or a result stripped of its conditions. For other tools
// the call ID locates the complete receipt in the local Pi transcript.
function locations(result: ToolResult) {
  if (!["read_page", "view_pdf_page", "read_card", "search_sources"].includes(result.toolName)) return;
  const [block] = result.content;
  if (block?.type !== "text") return;
  let source;
  try {
    source = JSON.parse(block.text);
  } catch {
    return; // Plain-text failure, not a source record.
  }
  const ref = ({ resourceId, revision, page }: { resourceId?: string; revision?: string; page?: number }) =>
    ({ resourceId, revision, page });
  if (!source) return;
  return {
    ...ref(source),
    region: result.toolName==="view_pdf_page" ? source.region : undefined,
    quoteWarning: source.quoteWarning,
    evidence: source.evidence?.map(ref),
    gaps: source.gaps?.map(ref),
  };
}

/** Project only new tool results. Never replace or mutate the stored transcript. */
export function fitToolResults(messages: AgentMessage[], availableTokens: number): AgentMessage[] {
  if (estimateRequest(messages) <= availableTokens) return messages;
  const projected = [...messages];
  const candidates = messages.flatMap((message, index) => {
    if (message.role !== "toolResult") return [];
    const text = JSON.stringify({
      toolCallId: message.toolCallId,
      ...locations(message),
      note: message.toolName==="view_pdf_page"
        ? "超出本轮预算，仅保留回查位置。未提供页图，不能据此判断图像内容。"
        : "超出本轮预算，仅保留回查位置。未提供正文，不能据此下结论；请分段核实，不要重复执行操作。",
    });
    const receipt: ToolResult = { ...message, content: [{ type: "text", text }] };
    const savings = estimateRequest([message]) - estimateTextTokens(text);
    return savings > 0 ? [{ index, receipt, savings }] : [];
  });
  // Keep smaller receipts in full when dropping a single large body suffices.
  for (const { index, receipt } of candidates.sort((a, b) => b.savings - a.savings)) {
    projected[index] = receipt;
    if (estimateRequest(projected) <= availableTokens) return projected;
  }
  throw new Error("本轮剩余空间不足以保留工具回执和回查位置，请分段读取材料或先整理前文。");
}
