import type { DiscussionState } from "../contracts/rc2.ts";
import type { Turn, TurnEvent } from "../contracts/v0.ts";
import type { LibraryHost, PageRef, SourceRef } from "../contracts/v02.ts";
import type { LearningHost } from "../contracts/v03.ts";
import { allowed, refKey, uniqueRefs, type Dependencies } from "./contextHistory.ts";
import type { HistoryStore } from "./history.ts";

type Correction = Dependencies & { text: string };
type PermittedIds = (id: string, allow: (ref: SourceRef) => boolean) => Promise<Set<string>>;

function preview(text: string, limit: number) {
  return text.length > limit ? text.slice(0,limit) + "…（节选）" : text;
}

export function openDiscussion(store: HistoryStore, library: LibraryHost, learning: LearningHost, permittedIds: PermittedIds) {
  const { db } = store;

  // Only the adjacent turn. Never search backwards for an older claim just
  // because it is still visible, and never read unsubmitted workspace fields.
  function adjacent(id: string, current?: string) {
    const row = db.prepare(`SELECT t.input,c.entry,c.refs,c.memory_ids FROM turns t
      LEFT JOIN context_turns c ON c.turn=t.id
      WHERE t.conversation=? AND t.rowid < COALESCE((SELECT rowid FROM turns WHERE id=? AND conversation=?),t.rowid+1)
      ORDER BY t.rowid DESC LIMIT 1`).get(id, current ?? null, id);
    if (!row) return;
    const turn: Turn = JSON.parse(String(row.input));
    const refs: SourceRef[] = row.refs ? JSON.parse(String(row.refs)) : [];
    const memoryIds: string[] = row.memory_ids ? JSON.parse(String(row.memory_ids)) : [];
    const pages: PageRef[] = [];
    const boards = new Map<string, string>();
    const deltas: string[] = [];
    let completed = false;
    if (turn.selection) pages.push(turn.selection);
    for (const event of db.prepare("SELECT body FROM events WHERE turn=? ORDER BY seq").iterate(turn.turnId)) {
      const item: TurnEvent = JSON.parse(String(event.body));
      if (item.type === "source") pages.push(item.anchor);
      if (item.type === "delta") deltas.push(item.text);
      if (item.type === "board") boards.set(item.blockId, item.markdown);
      if (item.type === "end") completed = item.status === "completed";
    }
    const deps = { refs: uniqueRefs([...refs, ...(turn.sources ?? []), ...pages]), memoryIds };
    return {
      turn, deps, pages, completed, reply: deltas.join(""), board: [...boards.values()].join("\n"),
      location: row.entry || turn.turnId,
    };
  }

  async function describe(id: string, turn?: Turn, authorizedMemories?:Set<string>) {
    store.conversation(id, turn?.scope);
    const row = db.prepare("SELECT correction,stats FROM discussions WHERE conversation=?").get(id);
    const correction: Correction | undefined = row?.correction ? JSON.parse(String(row.correction)) : undefined;
    const previous = adjacent(id, turn?.turnId);
    const route = await learning.route(id);
    const permitted = turn?.sources ?? (turn?.selection ? [turn.selection] : undefined);
    const docs = (permitted?.length === 0 ? [] : await library.library(id)).filter(doc => doc.current && doc.stage !== "failed" &&
      (!permitted || permitted.some(ref => refKey(ref) === refKey(doc))));
    const byId = new Map(docs.map(doc => [refKey(doc),doc]));
    const allows = (ref: SourceRef) => byId.has(refKey(ref));
    const needsMemory = previous?.deps.memoryIds.length || correction?.memoryIds.length;
    const memories = authorizedMemories ?? (needsMemory ? await permittedIds(id, allows) : new Set<string>());
    const view = { allows, memories };
    const refs: SourceRef[] = [];
    const memoryIds = new Set<string>();
    function include(deps: Dependencies) {
      refs.push(...deps.refs);
      for (const key of deps.memoryIds) memoryIds.add(key);
    }

    const lines: string[] = [];
    const current = route.nodes.find(node => node.id === route.current);
    const back = route.returnPoint?.page ?? route.returnPoint?.selection;
    if (current && (!back || allows(back))) lines.push("当前任务：" + current.title);
    if (back && allows(back)) {
      refs.push(back);
      lines.push("任务返回点：" + byId.get(refKey(back))!.title + " 第 " + back.page + " 页");
    }

    // A selection supplied with lookup off grants no automatic follow-up
    // context. A new selection likewise starts from its own location.
    const newExcerpt = turn && previous?.deps.refs.length && (turn.selection || previous.turn.sources?.length === 0);
    if (previous && !newExcerpt && allowed(previous.deps, view)) {
      const { reply, board, pages, location, completed } = previous;
      if (turn) {
        lines.push("上一轮学生原话位置：" + location + (reply ? "；小Z的公开回复见同轮。" : "。"));
        // The Pi transcript has the board operation, not a second teacher
        // utterance. Keep a complete short board, never a cut-off proof.
        if (board) lines.push(board.length <= 600 ? "小Z已公开的板书：" + JSON.stringify(board) : "较长板书见同轮。");
      } else {
        lines.push("我上次说：" + preview(previous.turn.text, 300));
        if (reply) lines.push("小Z上次回复：" + preview(reply, 480));
        if (board) lines.push("小Z的板书：" + preview(board, 300));
      }
      if (!completed) lines.push("这轮回复未完成。");
      const associated = uniqueRefs([...(previous.turn.sources ?? []), ...pages]);
      for (const source of associated) {
        const cited = [...new Set(pages.filter(page => refKey(page) === refKey(source)).map(page => page.page))];
        const title = byId.get(refKey(source))!.title;
        const label = cited.length ? " 第 " + cited.slice(0,8).join("、") + " 页" : "（选定资料）";
        lines.push("上轮关联：" + title + label + (turn ? "，版本 " + source.revision : ""));
      }
      if (!turn || associated.length || board) include(previous.deps);
    }
    if (correction) {
      if (allowed(correction, view)) {
        if (turn) {
          lines.push("学习者保存的讨论纠正：" + JSON.stringify(correction.text));
          include(correction);
        }
      } else if (!turn) {
        lines.push("纠正所关联的材料或记录已不可用，仅保留本地查看。");
      }
    }

    const discussion = lines.join("\n");
    const state: DiscussionState = {
      ...(row?.stats ? JSON.parse(String(row.stats)) : {}),
      discussion, correction: correction?.text ?? "",
    };
    return { state, refs: uniqueRefs(refs), memoryIds: [...memoryIds] };
  }

  async function getDiscussion(id: string) {
    return (await describe(id)).state;
  }

  async function correctDiscussion(id: string, correction: string) {
    store.conversation(id);
    const text = correction.trim();
    // Bind the correction to the facts currently shown, not the entire chat
    // or an older turn that has already been filtered out.
    const { refs, memoryIds } = await describe(id);
    db.prepare(`INSERT INTO discussions(conversation,correction) VALUES(?,?)
      ON CONFLICT(conversation) DO UPDATE SET correction=excluded.correction`)
      .run(id, text ? JSON.stringify({text, refs, memoryIds}) : "");
    return getDiscussion(id);
  }

  async function project(turn: Turn, authorizedMemories?:Set<string>) {
    const { state, refs, memoryIds } = await describe(turn.conversationId, turn, authorizedMemories);
    const boundary = state.discussion
      ? "当前讨论线索（只在相关时沿用；当前提问、选择与权限优先，不把旧约定当作本轮要求）：\n" + state.discussion
      : "";
    return { boundary, refs, memoryIds };
  }

  return { getDiscussion, correctDiscussion, project, async boundary(turn: Turn) { return (await project(turn)).boundary; } };
}
