import type { Turn } from "../contracts/v0.ts";
import type { DocumentInfo, PageRef } from "../contracts/v02.ts";
import { refKey } from "./contextHistory.ts";
import type { AuthorizedScope, RecentSourceContext } from "./library.ts";

// A visible page is a location, not a grant. Reconstruct its metadata from
// the live library and never forward arbitrary renderer fields or drafts.
export function workbenchContext(turn: Turn, scope: AuthorizedScope, recent?: RecentSourceContext) {
  const parts: string[] = [];
  const ui = turn.workbench;
  const visible = new Map<string, DocumentInfo>();
  function page(position?: PageRef) {
    if (!position || scope.disabled) return;
    const doc = scope.docs.find(d => refKey(d) === refKey(position));
    if (!doc || !Number.isInteger(position.page) || position.page < 1 || position.page > doc.pages) return;
    visible.set(refKey(doc), doc);
    return {title:doc.title, page:position.page};
  }
  if (ui) {
    parts.push("发送时学生看到的工作台（位置，不是正文或授权）：" + JSON.stringify({
      模式:ui.mode.slice(0,32), 面板:ui.panel.slice(0,32), 板书可见:ui.boardVisible,
      主文:page(ui.primary), 并读:page(ui.secondary),
    }));
  }
  const {selection} = turn;
  if (selection) {
    const selected = scope.docs.find(doc => refKey(doc) === refKey(selection));
    parts.push("所选原文：" + JSON.stringify({
      title:selected?.title, resourceId:selection.resourceId, revision:selection.revision,
      page:selection.page, pages:selected?.pages, quote:selection.quote, region:selection.region,
    }));
  }
  const catalog = new Map(visible);
  // Shared domain/project shelves should not spill into unrelated conversations.
  // Directly imported documents are the small working set; an explicit scope
  // or a user's named document takes precedence over this automatic directory.
  const local = scope.docs.filter(doc => doc.grant === "conversation" || !doc.grant);
  if (scope.disabled) {
    parts.push("本轮已关闭资料库检索，不检索资料库，也不用旧回合回复替代原文。");
  } else if (turn.sources?.length || scope.named) {
    for (const doc of scope.docs) catalog.set(refKey(doc), doc);
  } else if (!scope.explicit) {
    if (local.length <= 20) {
      for (const doc of local) catalog.set(refKey(doc), doc);
    }
    if (scope.docs.length > catalog.size) {
      parts.push(`当前会话资料库共有 ${scope.docs.length} 篇已授权资料。只列当前相关资料；其他材料按需查目录或检索，勿猜版本标识。`);
    }
  }
  if (recent?.activeDocs.length) {
    for (const doc of recent.activeDocs) catalog.set(refKey(doc), doc);
    parts.push("上一轮涉及的当前授权资料（讨论思路可接着谈，核实原文用本轮证据，换题时忽略）：" +
      JSON.stringify(recent.activeDocs.map(d=>d.title)));
  }
  if (catalog.size) {
    const label = scope.explicit ? "本轮已选授权资料（查证工具仅限这些版本）：" : "当前会话已授权资料（目录，不是原文）：";
    parts.push(label + JSON.stringify([...catalog.values()].map(({title, resourceId, revision, pages, format, indexedPages, status}) =>
      ({title, resourceId, revision, pages, format, ...(scope.explicit && {indexedPages,status})}))));
  }
  if (scope.unavailableCount) parts.push(`注意：有 ${scope.unavailableCount} 份所选资料当前未获授权、已撤权或不可读，已排除，不得猜测其内容。`);
  if (recent?.versionChanged) parts.push("注意：上一轮涉及的部分资料已更新为新版本，不沿用旧版内容，请按现有版本重新核查。");
  if (recent?.hadUnavailable) parts.push("注意：上一轮涉及的部分资料当前未获授权或已撤权，不得沿用旧回合回复替代原文。");
  return { parts, presented: [...catalog.values()] };
}
