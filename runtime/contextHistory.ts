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
  submitted?: string;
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

export const researchTools = new Set([
  "read_card","read_page","view_pdf_page","search_sources","list_files","read_file","web_search","read_web",
  "import_sources","refresh_library","list_sources","update_paper_card","open_document","download_pdf",
  "organize_spaces","study_route","research_desk","study_memory","study_notebook",
  "bind_workspace","write_file","edit_file","move_file","delete_file","create_directory","undo_file",
  "read_skill","run_python","run_terminal","file_history","workspace_jobs","parallel_review",
]);

// Older Parallax builds did not persist a link between the Pi user entry and
// its workbench turn. Source tool receipts themselves carry versioned anchors.
export function receiptRefs(message:AgentMessage): SourceRef[] {
  if (message.role !== "toolResult" || !researchTools.has(message.toolName)) return [];
  let data;
  try { data = JSON.parse(publicText(message)); } catch { return []; }
  return [data, ...(data?.evidence ?? []), ...(data?.gaps ?? []), ...(Array.isArray(data?.documents) ? data.documents : [])]
    .filter(ref => ref?.resourceId && ref.revision);
}

export function groupedHistory(entries: SessionEntry[], store?:HistoryStore, id?:string) {
  const groups:Group[] = [];
  const traces = new Map<string, Omit<Group,"id"|"number"|"rows">>();
  if (store && id) {
    for (const row of store.db.prepare(`SELECT turn,entry,refs,memory_ids,temporary,turns.input->>'text' AS submitted,
        (json_type(turns.input,'$.selection') IS NULL AND coalesce(json_array_length(turns.input,'$.sources'),0)=0) AS independent
        FROM context_turns
      JOIN turns ON turns.id=context_turns.turn WHERE turns.conversation=?`).all(id)) {
      traces.set(String(row.entry),{turnId:String(row.turn),submitted:String(row.submitted),
        refs:JSON.parse(String(row.refs)),memoryIds:JSON.parse(String(row.memory_ids)),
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

// Count calls, not successes. A tool can return a refusal in a normal response.
// Keep only one trail per turn, without opening the original documents again.
export function toolTrail(group:Group) {
  const counts = new Map<string,number>();
  for (const {message} of group.rows) {
    if (message.role!=="toolResult" || !researchTools.has(message.toolName)) continue;
    const label=message.toolName+(message.isError?"（失败）":"");
    counts.set(label,(counts.get(label)??0)+1);
  }
  if (!counts.size) return "";
  const labels=Array.from(counts,([name,count])=>count>1 ? name+"×"+count : name);
  return "【历史调用："+labels.join("、")+"；不代表成功或当前授权，结果须回查。】";
}

export function historicalRows(group:Group, rebuilt=false):MessageRow[] {
  const trail=toolTrail(group);
  const last=group.rows.findLast(row=>row.message.role==="assistant");
  return group.rows.flatMap((row):MessageRow[]=>{
    const {id,message}=row;
    // Activity labels and one-turn teaching preferences are not student quotes.
    if (message.role==="user" && group.submitted!==undefined)
      return [{id,message:{...message,content:group.submitted}}];
    if (message.role==="toolResult" && researchTools.has(message.toolName)) return [];
    if (message.role !== "assistant") return [row];
    // Remove both halves of transient calls. Board and calculation pairs can
    // still carry the teacher's public work, even in a mixed tool batch.
    const content = message.content.filter(block=>block.type!=="thinking" &&
      !(block.type==="toolCall" && researchTools.has(block.name)));
    if (row===last && trail) content.push({type:"text",text:"\n"+trail});
    if (!content.length) return [];
    const usage = message.usage;
    const total = usage.totalTokens || usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
    // Usage for a now-inaccessible checkpoint describes a different prefix.
    const adjusted = !rebuilt && total > group.temporary ? {...usage,totalTokens:total-group.temporary} :
      {...usage,totalTokens:0,input:0,output:0,cacheRead:0,cacheWrite:0};
    return [{id,message:{...message,content,usage:adjusted}}];
  });
}

export function historicalMessages(group:Group, rebuilt=false):AgentMessage[] {
  return historicalRows(group,rebuilt).map(row=>row.message);
}
