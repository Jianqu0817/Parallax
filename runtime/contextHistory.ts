import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import type { SourceRef } from "../contracts/v02.ts";
import type { Turn } from "../contracts/v0.ts";
import type { HistoryStore } from "./history.ts";

export interface Dependencies { refs: SourceRef[]; memoryIds: string[] }
export interface AccessView {
  allows: (ref: SourceRef) => boolean;
  memories: Set<string>;
}
export interface MessageRow { id: string; message: AgentMessage }
export interface Group extends Dependencies {
  id: string;
  number: number;
  turnId?: string;
  rows: MessageRow[];
  temporary: number;
  // The student's independently submitted words can outlive a teacher
  // response that relied on a document or recalled memory.
  independent?: boolean;
}
export interface Checkpoint extends Dependencies {
  kind: "parallax-learning";
  historyLinked?: true;
  firstKeptEntryId: string;
  keptFrom: string;
}

export const refKey = (r:SourceRef) => JSON.stringify([r.resourceId,r.revision]);
export function uniqueRefs(refs:SourceRef[]) {
  return [...new Map(refs.map(({resourceId,revision}) => [refKey({resourceId,revision}),{resourceId,revision}])).values()];
}

export function allowed(deps: Dependencies, view: AccessView) {
  return deps.refs.every(view.allows) && deps.memoryIds.every(id => view.memories.has(id));
}

export function publicText(message:AgentMessage):string {
  if (message.role !== "user" && message.role !== "assistant" && message.role !== "toolResult") return "";
  if (typeof message.content === "string") return message.content;
  return message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
}

export const researchTools = new Set(["read_card","read_page","search_sources","list_files","read_file","web_search","read_web"]);

// Older Parallax builds did not persist a link between the Pi user entry and
// its workbench turn. Source tool receipts themselves carry versioned anchors.
export function receiptRefs(message:AgentMessage): SourceRef[] {
  if (message.role !== "toolResult" || !researchTools.has(message.toolName)) return [];
  let data;
  try { data = JSON.parse(publicText(message)); } catch { return []; }
  return [data, ...(data?.evidence ?? []), ...(data?.gaps ?? [])]
    .filter(ref => ref?.resourceId && ref.revision);
}

export function groupedHistory(entries: SessionEntry[], store?:HistoryStore, id?:string) {
  const groups:Group[] = [];
  const traces = new Map<string, Dependencies & {temporary:number;turnId?:string;independent?:boolean}>();
  if (store && id) {
    for (const row of store.db.prepare(`SELECT turn,entry,refs,memory_ids,temporary,
        (json_type(turns.input,'$.selection') IS NULL AND coalesce(json_array_length(turns.input,'$.sources'),0)=0) AS independent
        FROM context_turns
      JOIN turns ON turns.id=context_turns.turn WHERE turns.conversation=?`).all(id)) {
      traces.set(String(row.entry),{turnId:String(row.turn),refs:JSON.parse(String(row.refs)),memoryIds:JSON.parse(String(row.memory_ids)),
        temporary:Number(row.temporary),independent:!!row.independent});
    }
  }
  for (const entry of entries) {
    if (entry.type !== "message") continue;
    const message = entry.message;
    if (message.role === "user") {
      groups.push({id:entry.id, number:groups.length+1, rows:[],
        ...traces.get(entry.id) ?? {refs:[],memoryIds:[],temporary:0}});
    }
    const group = groups.at(-1);
    if (!group || message.role === "system") continue;
    group.rows.push({id:entry.id,message});
    // Persisted traces already hold the received tool editions. Parse
    // untracked receipts and the active tool loop, not every old PDF again.
    if (!traces.has(group.id)) group.refs.push(...receiptRefs(message));
  }
  const last=groups.at(-1);
  if (last && traces.has(last.id)) {
    for (const {message} of last.rows) last.refs.push(...receiptRefs(message));
  }
  // For pre-upgrade turns, match only actual user input, never an assistant's
  // paraphrase. A match supplies provenance, not a second copy of the chat.
  if (store && id && groups.some(g=>!traces.has(g.id) && g!==groups.at(-1))) {
    const old = store.db.prepare(`SELECT t.id,t.input FROM turns t LEFT JOIN context_turns p ON t.id=p.turn
      WHERE t.conversation=? AND p.turn IS NULL ORDER BY t.rowid`).all(id);
    const events = store.db.prepare("SELECT body FROM events WHERE turn=? AND body->>'type'='source'");
    for (const row of old) {
      const turn:Turn=JSON.parse(String(row.input));
      const group=groups.find(g => !traces.has(g.id) && publicText(g.rows[0].message).includes(turn.text));
      if (!group) continue;
      group.turnId=turn.turnId;
      traces.set(group.id,group);
      const anchors = events.all(row.id).map(e=>JSON.parse(String(e.body)).anchor);
      group.refs.push(...turn.sources ?? [], ...anchors);
      if (turn.selection) group.refs.push(turn.selection);
    }
  }
  for (const group of groups) group.refs=uniqueRefs(group.refs);
  return groups;
}

export function visibleHistory(entries:SessionEntry[], groups:Group[], view:AccessView, currentId?:string) {
  const latest = entries.findLast(e=>e.type === "compaction");
  const details = latest?.details as Checkpoint | undefined;
  let index = latest && details?.kind === "parallax-learning" &&
    details.firstKeptEntryId === latest.firstKeptEntryId && allowed(details,view)
    ? groups.findIndex(group=>group.id === details.firstKeptEntryId) : -1;
  // A legacy summary may omit a dependency that was recovered on upgrade.
  if (index >= 0 && !details?.historyLinked && groups.slice(0,index).some(g=>!allowed(g,view))) index = -1;
  // A mixed-source summary cannot be edited safely by keyword. Reconstruct
  // just its permitted history from the append-only Pi branch instead.
  return {
    rebuilt: !!latest && index < 0,
    checkpoint: index >= 0 && latest && details ? {summary:latest.summary, details, timestamp:Date.parse(latest.timestamp)} : undefined,
    groups: groups.slice(Math.max(0,index)).flatMap(group=>{
      if (group.id===currentId || allowed(group,view)) return [group];
      if (!group.independent) return [];
      return [{...group, rows:group.rows.slice(0,1), refs:[], memoryIds:[], temporary:0}];
    }),
  };
}

export const previousReceipt = "前轮资料已查阅，原文请按当前权限重新核对。";

export function historicalMessages(group:Group, rebuilt=false):AgentMessage[] {
  return group.rows.flatMap(({message}):AgentMessage[]=>{
    if (message.role==="toolResult" && researchTools.has(message.toolName)) {
      // Full evidence stays on disk. A later question can re-open the original.
      return [{...message,content:[{type:"text",text:previousReceipt}]}];
    }
    if (message.role !== "assistant") return [message];
    const content = message.content.filter(b=>b.type!=="thinking");
    const usage = message.usage;
    const total = usage.totalTokens || usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
    // Usage for a now-inaccessible checkpoint describes a different prefix.
    const adjusted = !rebuilt && total > group.temporary ? {...usage,totalTokens:total-group.temporary} :
      {...usage,totalTokens:0,input:0,output:0,cacheRead:0,cacheWrite:0};
    return [{...message,content,usage:adjusted}];
  });
}
