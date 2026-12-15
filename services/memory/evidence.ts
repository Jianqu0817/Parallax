import type { Turn, TurnEvent } from "../../contracts/v0.ts";
import type { SourceRef } from "../../contracts/v02.ts";
import type { AbilityRecord } from "../../contracts/v03.ts";
import type { ResearchTask } from "../../contracts/v04.ts";
import type { MemoryInput, MemoryItem } from "../../contracts/v05.ts";
import { memoryCandidate } from "../../intelligence/memory.ts";
import type { HistoryStore } from "../../runtime/history.ts";
import type { Workspace } from "../workspace/index.ts";
import { readExperiment } from "../praxis/index.ts";

type Observation = Parameters<typeof memoryCandidate>[0];
type Source = Observation["sources"][number];
export type AllowSource = (ref: SourceRef) => boolean;

// Memory scope grants access to a record, not to the papers behind it. The
// calling conversation must still be able to use every contributing version.
export function projectionReader(store: HistoryStore, id: string, allowSource?: AllowSource) {
  const { db } = store;
  const context = db.prepare("PRAGMA table_info(context_turns)").get()
    ? db.prepare("SELECT refs,memory_ids FROM context_turns WHERE turn=?") : undefined;
  const cited = db.prepare("SELECT body->'anchor' AS anchor FROM events WHERE turn=? AND body->>'type'='source'");
  const revoked = db.prepare("SELECT 1 FROM revoked_sources WHERE resource=?");
  // A turn may narrow access, never widen it. Resolve the live scope too:
  // the user may have unlinked a domain since the turn started.
  const editions = db.prepare("PRAGMA table_info(editions)").get()
    ? db.prepare("SELECT conversation,revision,current FROM editions WHERE resource=?")
    : undefined;
  function permitted(owner: string, ref: SourceRef) {
    if (revoked.get(ref.resourceId)) return false;
    if (allowSource && !allowSource({ resourceId: ref.resourceId, revision: ref.revision })) return false;
    const rows = editions?.all(ref.resourceId);
    // Legacy snapshots without a library index are private to their owner.
    if (!rows?.length) return owner === id;
    return rows.some(row => row.current && row.revision === ref.revision &&
      (row.conversation === id || row.conversation === store.projectLibrary(id) ||
        store.domainLibraries(id).includes(String(row.conversation))));
  }

  function dependenciesOf(item: MemoryItem, turn: Turn | undefined, refs: SourceRef[]) {
    const dependencies: string[] = [];
    if (turn) {
      if (turn.selection) refs.push(turn.selection);
      refs.push(...turn.sources ?? []);
      for (const row of cited.all(turn.turnId)) refs.push(JSON.parse(String(row.anchor)));
      const prior = context?.get(turn.turnId);
      if (prior) {
        refs.push(...JSON.parse(String(prior.refs)));
        dependencies.push(...JSON.parse(String(prior.memory_ids)));
      }
    }
    if (!refs.every(ref => permitted(item.conversationId, ref))) return null;
    // An edit of a recorded utterance can be stored without its original
    // turnId. Its revision chain is then the only remaining provenance.
    if (item.supersedes && !turn && !item.anchor && !item.taskId) dependencies.push(item.supersedes);
    return dependencies;
  }
  return { permitted, dependenciesOf };
}

// The caller supplies a summary and locators. Fetch the evidence from its owner,
// never from a renderer-supplied author, quote, assessment or experiment result.
export function evidenceReader(store: HistoryStore, workspace: Workspace, dataDir: string) {
  const { db } = store;
  return async function verify(conversationId: string, input: MemoryInput, id: string, at: number, savedQuote?: string) {
    const { kind, text, conditions, questionId, expiresAt, supersedes, counters, supports } = input;
    if (!text?.trim()) throw new Error("请填写要保留的内容。");
    if (questionId && !db.prepare("SELECT 1 FROM question_links WHERE conversation=? AND question=?")
      .get(conversationId, questionId)) throw new Error("当前会话未关联这个问题。");
    const scope = conversationId;
    const data: MemoryInput = { kind, text, conditions, questionId, expiresAt, supersedes, counters, supports };
    if(supersedes && input.revisionReason?.trim()) data.revisionReason=input.revisionReason.trim();
    let source: Source;
    let turn: Turn | undefined;
    const refs: SourceRef[] = [];
    let author: string;
    switch (kind) {
      case "idea":
      case "preference": {
        if (kind === "preference") {
          if (input.stable !== true) throw new Error("请先确认这是长期偏好。");
          data.stable = true;
        }
        data.turnId = input.turnId;
        if (input.turnId) turn = store.answer(conversationId, input.turnId);
        const quote = turn ? turn.text : text;
        if (quote !== text) throw new Error("内容与这次发言的原话不符。");
        const turnId = input.turnId ?? "手记:" + id;
        source = { via: "user", id: "user:" + turnId, conversationId, scope, turnId, quote };
        author = "我";
        break;
      }
      case "opinion": {
        const { turnId } = input;
        if (!turnId) throw new Error("请选择小Z发表观点的回合。");
        turn = store.answer(conversationId, turnId);
        const events: TurnEvent[] = db.prepare("SELECT body FROM events WHERE turn=? ORDER BY seq")
          .all(turnId).map(row => JSON.parse(String(row.body)));
        const end = events.at(-1);
        if (end?.type !== "end" || end.status !== "completed") throw new Error("这次回答没有完成。");
        const quote = events.map(event => event.type === "delta" ? event.text : "").join("");
        source = { via: "assistant", id: "assistant:" + turnId, conversationId, scope, turnId, quote };
        data.turnId = turnId;
        author = text === quote ? "小Z" : "我摘记的小Z观点";
        break;
      }
      case "claim": {
        const { anchor } = input;
        if (!anchor?.quote?.trim()) throw new Error("专业命题需要可核对的逐字引文。");
        await workspace.verify(conversationId, anchor);
        const { resourceId, revision, page, quote, region } = anchor;
        data.anchor = { resourceId, revision, page, quote, region };
        source = { via: "paper", id: `paper:${resourceId}:${revision}`, scope, anchor: data.anchor };
        author = "我摘记的文献命题";
        break;
      }
      case "ability": {
        const row = db.prepare("SELECT entry FROM ability_records WHERE conversation=? AND id=? AND corrected IS NULL")
          .get(conversationId, input.evidenceId ?? "");
        if (!row) throw new Error("找不到有效的能力证据。");
        const entry: AbilityRecord = JSON.parse(String(row.entry));
        turn = store.answer(conversationId, entry.turnId);
        if (entry.conversationId !== conversationId || !turn.text.includes(entry.quote)) {
          throw new Error("能力证据与原作答不符。");
        }
        source = { ...entry, via: "answer", id: "ability:" + entry.id, scope };
        data.evidenceId = entry.id;
        data.turnId = entry.turnId;
        author = "我摘记的单次作答";
        break;
      }
      case "task":
      case "episode":
      case "observation": {
        if(kind==="episode" && !input.taskId){
          source={via:"checkpoint",id:"episode:"+id,scope,quote:text};
          author="我记录的学习经历";
          break;
        }
        const row = db.prepare("SELECT body FROM research_tasks WHERE conversation=? AND id=?")
          .get(conversationId, input.taskId ?? "");
        if (!row) throw new Error("当前会话中找不到这项任务。");
        const task: ResearchTask = JSON.parse(String(row.body));
        refs.push(...task.sources);
        for (const evidence of task.evidence?.evidence ?? []) refs.push(evidence.anchor);
        data.taskId = task.id;
        data.questionId = task.questionId;
        if (kind === "observation") {
          const receipt = await readExperiment(dataDir, task.id);
          if (!receipt || receipt.path !== task.artifact || receipt.summary !== task.observation) {
            throw new Error("实验结果缺少可核对的产物和回执。");
          }
          source = { via: "receipt", id: "receipt:" + task.id, scope, quote: receipt.summary };
          author = "我摘记的合成实验";
        } else {
          const checkpoint = savedQuote === undefined
            ? task.checkpoints.at(-1) : task.checkpoints.find(step => step.detail === savedQuote);
          if (!checkpoint) throw new Error("任务还没有对应的检查点。");
          source = { via: "checkpoint", id: "task:" + task.id, scope, quote: checkpoint.detail };
          author = "我摘记的任务进展";
        }
        break;
      }
      default: throw new Error("不支持这种记忆类型。");
    }
    const quote = source.via === "paper" ? source.anchor.quote : source.quote;
    const observation = memoryCandidate({ ...data, id, scope, at, sources: [source] });
    if (!observation || (savedQuote !== undefined && quote !== savedQuote)) {
      throw new Error("原始证据不足或已发生变化。");
    }
    const item: MemoryItem = { ...data, id, conversationId, at, author, sourceId: source.id, quote, status: "current" };
    return { item, observation, turn, refs };
  };
}
