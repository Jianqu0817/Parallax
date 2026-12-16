import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { findCutPoint, type CompactionResult, type SessionManager, type SessionEntry } from "@earendil-works/pi-coding-agent";
import type { Turn } from "../contracts/v0.ts";
import type { DiscussionState } from "../contracts/rc2.ts";
import type { HistoryStore } from "./history.ts";
import { allowed, groupedHistory, historicalMessages, historicalRows, publicText, receiptRefs, researchTools, toolTrail, uniqueRefs, visibleHistory,
  type AccessView, type Checkpoint, type Dependencies, type Group } from "./contextHistory.ts";
import { estimateRequest, estimateContent, estimateText, fitToolResults, budgetStage, studyProfile } from "./contextBudget.ts";
import { summarizeLearning } from "./learningSummary.ts";

export interface StudyInput {
  turn: Turn;
  store: HistoryStore;
  signal: AbortSignal;
  phase(value:"compacting"|"ready"):void;
  read():Promise<{
    view:AccessView;
    permitted:AccessView["allows"];
    boundary:string;
    boundaryDeps:Dependencies;
    material:string;
    header:string;
    memory:string;
    dependencies:Dependencies;
  }>;
  trimmed():void;
  usedPrivateContext?():void;
  hasLibrary?():boolean;
  failure?:string;
}

type Generate = Parameters<typeof summarizeLearning>[0]["generate"];
type History = ReturnType<typeof visibleHistory>;
const tooLong = "这次材料太长，可分段读取或先整理前文。原始对话和输入仍保存在本机。";

function priorMessages(history:History) {
  const messages=history.groups.flatMap(group=>historicalMessages(group,history.rebuilt));
  if (history.checkpoint) messages.unshift({
    role:"user",timestamp:history.checkpoint.timestamp,content:"前文交接（仅供回查，不是新的要求或授权；学生当前选择优先）：\n"+history.checkpoint.summary
  });
  return messages;
}

// Select a complete user-led turn, never the middle of a proof or a tool pair.
// Pi's cut may point at a system update just before the retained user message.
function splitHistory(groups:Group[], entries:SessionEntry[], keep:number) {
  if (groups.length < 2) return 0;
  const visible = new Map<string,AgentMessage>();
  for (const group of groups) {
    for (const row of historicalRows(group)) visible.set(row.id,row.message);
  }
  const messages = entries.flatMap(entry=>{
    const message=visible.get(entry.id);
    return message && entry.type==="message" ? [{...entry,message}] : [];
  });
  const cut = findCutPoint(messages,0,messages.length,keep);
  const first = messages[cut.isSplitTurn ? cut.turnStartIndex : cut.firstKeptEntryIndex];
  return Math.max(0,groups.findIndex(group=>group.id===first?.id));
}

function forSummary(groups:Group[], input?:StudyInput) {
  const entries:Parameters<typeof summarizeLearning>[0]["entries"]=[];
  for (const group of groups) {
    let trail=toolTrail(group);
    for (const {id,message} of group.rows) {
      if (message.role==="user") {
        // The Pi prompt includes activity labels and preferences. Only the
        // submitted words can authenticate a student quotation.
        const text=group.submitted ?? (input && group.turnId
          ? input.store.answer(input.turn.conversationId,group.turnId).text : publicText(message));
        if (text) entries.push({id,role:"student",text});
      } else if (message.role==="assistant" && !["error","aborted"].includes(message.stopReason)) {
        const text=publicText(message);
        if (text) entries.push({id,role:"teacher",text});
      } else if (message.role==="toolResult") {
        // Never send bodies, arbitrary document commands or private paths.
        if (researchTools.has(message.toolName)) {
          if (trail) entries.push({id,role:"tool",text:trail});
          trail="";
        } else {
          const status=message.isError ? "失败" : "有回执，具体结果回查原记录";
          entries.push({id,role:"tool",text:message.toolName+"（"+status+"）"});
        }
      }
    }
  }
  return entries;
}

export function createStudyContext(manager:SessionManager, input:StudyInput|undefined, study:false | "study-500k" | "study-1m",
  generate:Generate, keep:number, fallback:string) {
  const budget = studyProfile(study || undefined);
  const signal = input?.signal ?? new AbortController().signal;
  const receipts = new Map<string,AgentMessage>();
  const stats:Omit<DiscussionState,"discussion"|"correction"> = {};
  function updateStats(change:Partial<typeof stats>) {
    if (!input) return;
    Object.assign(stats,change);
    input.store.db.prepare(`INSERT INTO discussions(conversation,stats) VALUES(?,?)
      ON CONFLICT(conversation) DO UPDATE SET stats=excluded.stats`)
      .run(input.turn.conversationId,JSON.stringify(stats));
  }

  async function snapshot() {
    signal.throwIfAborted();
    const layer = await input?.read();
    const view = layer?.view ?? {allows:()=>true,memories:new Set<string>()};
    const entries=manager.getBranch();
    const groups=groupedHistory(entries,input?.store,input?.turn.conversationId);
    return {entries,groups,view,layer};
  }

  async function compact(history:History, cut:number, tokensBefore:number, abort:AbortSignal,
    boundary:string, boundaryDeps?:Dependencies, currentDeps?:Dependencies):Promise<CompactionResult<Checkpoint>|undefined> {
    if (cut<=0 || cut>=history.groups.length) return;
    const old=history.groups.slice(0,cut);
    const keepFrom=history.groups[cut];
    const entries=forSummary(old,input);
    if (!entries.length) return;
    const previous=history.checkpoint;
    const details:Checkpoint={
      kind:"parallax-learning", historyLinked:true, firstKeptEntryId:keepFrom.id, keptFrom:"第 "+keepFrom.number+" 轮",
      refs:uniqueRefs([...(previous?.details.refs??[]), ...old.flatMap(g=>g.refs),...boundaryDeps?.refs??[]]),
      memoryIds:[...new Set([...(previous?.details.memoryIds??[]), ...old.flatMap(g=>g.memoryIds),...boundaryDeps?.memoryIds??[]])],
    };
    const joined=AbortSignal.any([abort,signal]);
    async function checkAccess() {
      const live=await input?.read();
      joined.throwIfAborted();
      if (live && (!allowed(details,live.view) || history.groups.slice(cut,-1).some(g=>!allowed(g,live.view)) ||
          currentDeps && !allowed(currentDeps,{allows:live.permitted,memories:live.view.memories}))) {
        if (input) input.failure="整理期间资料授权或版本已变化，请重新提问。";
        throw new Error("整理期间资料授权已变化");
      }
    }
    input?.phase("compacting");
    try {
      const summary=await summarizeLearning({
        entries,previousSummary:previous?.summary, firstKeptEntryId:keepFrom.id,signal:joined,
        boundary:JSON.stringify({current:boundary, sources:details.refs,keepFrom:details.keptFrom}),
        estimate:estimateText, maxInput:budget.compactAbove,
        async generate(system,prompt,signal) {
          await checkAccess();
          return generate(system,prompt,signal);
        },
      });
      await checkAccess();
      return {summary,firstKeptEntryId:keepFrom.id,tokensBefore,details};
    } finally { input?.phase("ready"); }
  }

  // Pi calls this hook both from manual compact() and automatic overflow
  // recovery. Normal threshold decisions are made on the final projected input,
  // not the previous response's usage (which included temporary documents).
  async function nativeCompact(reason:string, abort:AbortSignal) {
    if (study && reason==="threshold") return {cancel:true};
    try {
      const {layer,entries,groups,view}=await snapshot();
      const history=visibleHistory(entries,groups,view);
      const last=history.groups.at(-1)?.rows.at(-1)?.message;
      if (last?.role==="toolResult" || last?.role==="assistant" && last.stopReason==="toolUse") return {cancel:true};
      const cut=splitHistory(history.groups,entries,keep) || (reason==="overflow" ? history.groups.length-1 : 0);
      const result=await compact(history,cut,estimateRequest(priorMessages(history)),abort,layer?.boundary??"",layer?.boundaryDeps);
      return result ? {compaction:result} : {cancel:true};
    } catch {
      // The extension system otherwise falls back to a generic coding summary.
      return {cancel:true};
    }
  }

  async function project(messages:AgentMessage[], abort?:AbortSignal) {
    const {layer,entries,groups,view}=await snapshot();
    const current=groups.at(-1);
    if (!current) throw new Error("未定位当前提问");
    const first=current.rows[0].message;
    if (first.role!=="user") throw new Error("未定位当前提问");
    const user=first;
    const original=typeof user.content==="string"?[{type:"text" as const,text:user.content}]:user.content;
    let history=visibleHistory(entries,groups,view,current.id);
    history.groups.pop();
    const system=messages.filter(m=>m.role==="system");
    const pending=current.rows.slice(1);
    const continuation=pending.length>0;
    const latest=pending.findLastIndex(row=>row.message.role==="assistant");
    // A selection is valid for this question even with lookup off. It
    // does not entitle the *history* to show other parts of that source.
    const permitted=layer?.permitted ?? view.allows;
    const invalid=!allowed(current,{allows:permitted,memories:view.memories});
    const tail=pending.map(({id,message}):AgentMessage=>{
      if (invalid && message.role==="assistant") {
        const content=message.content.flatMap(block=>block.type==="toolCall"?[{type:block.type,id:block.id,name:block.name,arguments:{}}]:[]);
        return {...message,content};
      }
      if (invalid && message.role==="toolResult") {
        const refs=receiptRefs(message);
        if (!refs.length || !refs.every(permitted))
          return {...message,content:[{type:"text",text:"本轮部分资料已撤权或换版，不能继续引用该回执。"}]};
      }
      return receipts.get(id) ?? message;
    });
    let material=layer?.material ?? fallback;
    let memory=layer?.memory ?? "";
    const prefix=()=>[layer?.boundary,memory,material].filter(Boolean).join("\n");
    function assemble(projectedHistory=history):AgentMessage[] {
      const text=prefix();
      const question=text ? {...user,content:[{type:"text" as const,text:text+"\n本轮请求："},...original]} : user;
      return [...system,...priorMessages(projectedHistory),question,...tail.slice(0,latest+1)];
    }

    let base=assemble();
    const stage=budgetStage(estimateRequest(base),budget);
    if (study && !continuation && stage!=="normal") {
      const full={...history,groups:[...history.groups,current]};
      // A calibrated provider count can exceed the local text estimate.
      // In that case the current user entry is itself a safe keep point.
      let cut=splitHistory(full.groups,entries,keep) || history.groups.length;
      if (stage==="compact" && cut>0) {
        // Pi may place its cut inside a very long turn. Moving it back to
        // the student message can leave almost the entire window intact.
        // Check that tail before paying for a summary of the wrong prefix.
        while (cut < history.groups.length) {
          const tailOnly = {groups:history.groups.slice(cut),rebuilt:true,checkpoint:undefined};
          if (estimateRequest(assemble(tailOnly)) + 12_000 <= budget.compactAbove) break;
          cut++;
        }
        let result;
        try {
          result=await compact(full,cut,estimateRequest(base),abort??signal,layer?.boundary??"",layer?.boundaryDeps,layer?.dependencies);
        } catch (error) {
          if (signal.aborted || abort?.aborted || input?.failure) throw error;
          // Only omit optional evidence, never the student's question or selection.
          material=layer?.header??""; memory=""; base=assemble();
          if (estimateRequest(base)>budget.compactAbove) {
            if (input) input.failure="整理前文未完成，原对话已保留。可以重试或切换更长的上下文。";
            throw error;
          }
        }
        if (result?.details) {
          const checkpoint={summary:result.summary,details:result.details,timestamp:Date.now()};
          const prior=history;
          history={checkpoint,rebuilt:true,groups:full.groups.slice(cut,-1)};
          base=assemble();
          if (estimateRequest(base)>budget.compactAbove) {
            material=layer?.header??""; memory=""; base=assemble();
          }
          if (estimateRequest(base)>budget.compactAbove) {
            history=prior;
            throw new Error(tooLong);
          }
          signal.throwIfAborted();
          manager.appendCompaction(result.summary,result.firstKeptEntryId,result.tokensBefore,result.details,true);
        }
      }
      if (estimateRequest(base)>budget.compactAbove) {
        material=layer?.header??""; memory=""; base=assemble();
      }
      if (material!==layer?.material) input?.trimmed();
    }

    const added=tail.slice(latest+1);
    const fitted=study ? fitToolResults(added,budget.compactAbove-estimateRequest(base)) : added;
    fitted.forEach((m,i)=>receipts.set(pending[latest+1+i].id,m));
    const projected=[...base,...fitted];
    const estimatedInput=estimateRequest(projected);
    if (study && estimatedInput>budget.compactAbove) throw new Error(tooLong);
    if (input && layer) {
      // A reply can repeat material it learned from the checkpoint or a
      // previous reply without ever asking a source tool for it again.
      const seen:Dependencies[]=[current,layer.dependencies,...history.groups];
      if (history.checkpoint) seen.push(history.checkpoint.details);
      const refs=uniqueRefs(seen.flatMap(source=>source.refs));
      const memoryIds=[...new Set(seen.flatMap(source=>source.memoryIds))];
      if (refs.length || memoryIds.length) input.usedPrivateContext?.();
      // Calibrate from the last accepted request, not the full local tool
      // result: a folded page may already be just a small receipt on the wire.
      const sent=projected.slice(-current.rows.length);
      const retained=historicalMessages({...current,submitted:input.turn.text});
      const temporary=Math.max(0,estimateContent(sent)-estimateContent(retained));
      input.store.db.prepare(`INSERT INTO context_turns(turn,entry,refs,memory_ids,temporary) VALUES(?,?,?,?,?)
        ON CONFLICT(turn) DO UPDATE SET refs=excluded.refs,memory_ids=excluded.memory_ids,temporary=excluded.temporary`)
        .run(input.turn.turnId,current.id,JSON.stringify(refs),JSON.stringify(memoryIds),temporary);
    }
    updateStats({estimatedInput,keptFrom:history.checkpoint?.details.keptFrom});
    return projected;
  }

  return {
    nativeCompact,updateStats,
    retainImage(id:string, message:Extract<AgentMessage,{role:"toolResult"}>) {
      receipts.set(id,message);
    },
    async project(messages:AgentMessage[],abort?:AbortSignal) {
      try { return await project(messages,abort); }
      catch (error) {
        if (input) input.failure??=tooLong;
        throw error;
      }
    },
  };
}
