import type { Anchor, Turn } from "../contracts/v0.ts";
import type { AbilityRecord } from "../contracts/v03.ts";
import type { MemoryInput, MemoryItem, MemoryKind } from "../contracts/v05.ts";
import { lexicalScores } from "./text.ts";

// Domain projections, not a storage or permissions API. The host verifies the
// excerpts, supplies stable unique IDs and maps its authorized scopes to keys.
type Source = { id: string; scope: string } & (
  | ({ via: "user" | "assistant"; quote: string } & Pick<Turn, "conversationId" | "turnId">)
  | ({ via: "answer" } & AbilityRecord)
  | { via: "paper"; anchor: Anchor }
  | { via: "receipt" | "checkpoint"; quote: string }
);

const origins = {
  preference: "user", idea: "user", opinion: "assistant", ability: "answer",
  claim: "paper", observation: "receipt", task: "checkpoint", episode: "checkpoint",
} as const satisfies Record<MemoryKind, Source["via"]>;

type Observation = Pick<MemoryInput, "text" | "questionId" | "stable" | "expiresAt" |
  "conditions" | "supersedes" | "revisionReason" | "counters" | "supports"> & {
  id: string; scope: string; at: number; kind: MemoryKind | "chat"; sources: readonly Source[];
};

function traceable(source: Source, item: Observation) {
  if (item.kind === "chat" || source.via !== origins[item.kind]) return false;
  if (!source.id || source.scope !== item.scope) return false;
  if (source.via === "paper") {
    const { resourceId, revision, page, quote } = source.anchor;
    return !!resourceId && !!revision && page > 0 && !!quote.trim();
  }
  if (!source.quote.trim()) return false;
  if (source.via === "answer" || source.via === "user" || source.via === "assistant") {
    if (!source.conversationId || !source.turnId) return false;
    if (source.via === "answer") return ["supported", "assisted", "counter"].includes(source.status);
    // Ideas and preferences are the user's words, not an inferred profile.
    if (source.via === "user" && source.quote !== item.text) return false;
  }
  return true;
}

// "answer" denotes a verified performance, not self-report or a teacher reply.
// A checkpoint is an outcome, unresolved issue or return point, not a chat log.
export function memoryCandidate(item: Observation, withdrawnSources: ReadonlySet<string> = new Set()) {
  if (item.kind === "chat" || !item.text.trim()) return null;
  if (item.kind === "preference" && !item.stable) return null;
  const sources = item.sources.filter(source => !withdrawnSources.has(source.id) && traceable(source, item));
  if (!sources.length) return null;
  const { id, scope, at, kind, text, questionId, conditions, expiresAt, supersedes, supports, counters, revisionReason } = item;
  return { id, scope, at, kind, text, questionId, conditions, expiresAt, supersedes, supports, counters, sources,
    revisionReason, stable: kind === "preference" ? true : undefined };
}

type Recall = {
  scope: string; additionalScopes?: readonly string[]; now: number; query: string;
  questionId?: string; history?: boolean; includePreferences?: boolean;
  withdrawn?: readonly string[]; withdrawnSources?: readonly string[];
  // Host retains this set when compacting away superseding revisions.
  superseded?: readonly string[];
  budget: number; measure?: (context: string) => number;
};

const day = 86_400_000;

// A later opinion can quote a previous memory without citing its paper again.
// Only admit a derived record after all its actual inputs have been admitted.
// A support/counter link is not by itself proof of such a dependency.
export function supportedMemoryIds(inputs: ReadonlyMap<string, readonly string[]>) {
  const supported = new Set<string>();
  const dependents = new Map<string, string[]>();
  const missing = new Map<string, number>();
  for (const [id, dependencies] of inputs) {
    if (!dependencies.length) supported.add(id);
    missing.set(id, dependencies.length);
    for (const parent of dependencies) {
      const children = dependents.get(parent) ?? [];
      children.push(id);
      dependents.set(parent, children);
    }
  }
  for (const parent of supported) {
    for (const child of dependents.get(parent) ?? []) {
      const count = missing.get(child)! - 1;
      missing.set(child, count);
      if (count === 0) supported.add(child);
    }
  }
  return supported;
}

// One JSON line per memory. Each item has one verified origin and scope, so
// state these once. Exact quotations stay distinct from summaries.
function contextLine(record: NonNullable<ReturnType<typeof memoryCandidate>> & Pick<MemoryItem, "status">) {
  const { id, scope, at, kind, text, sources, status, questionId, expiresAt, conditions,
    supersedes, counters, supports } = record;
  const verbatim = sources.every(source => (source.via === "paper" ? source.anchor.quote : source.quote) === text);
  const locations = sources.map(source => {
    if (source.via === "paper") {
      const { quote, ...anchor } = source.anchor;
      return { id: source.id, ...anchor, 原文: verbatim ? undefined : quote };
    }
    const quote = verbatim ? undefined : source.quote;
    if (source.via === "answer") {
      const { conversationId, turnId, ability, goal, status, hints, reason, due } = source;
      return { id: source.id, 会话: conversationId, 回合: turnId, 作答: quote, ability, goal,
        status, hints, reason: reason === text ? undefined : reason, due };
    }
    if (source.via === "user" || source.via === "assistant") {
      return { id: source.id, 会话: source.conversationId, 回合: source.turnId, 原文: quote };
    }
    return { id: source.id, 原文: quote };
  });
  return JSON.stringify({ id, 域: scope, 时间ms: at, 类型: kind, 状态: status, 问题: questionId,
    到期ms: expiresAt, 条件: conditions, 修订了: supersedes, 修订理由: record.revisionReason, 反驳: counters, 支持: supports,
    [verbatim ? "原文" : "摘要"]: text, 来源: origins[kind], 定位: locations });
}

/** Times in ms. By default the budget measures UTF-16 units of the exact
 * returned context, not tokens. Pass the active model's counter for tokens. */
export function recallMemory(rows: readonly Observation[], request: Recall) {
  const allowed = new Set([request.scope, ...request.additionalScopes ?? []]);
  const withdrawn = new Set(request.withdrawn);
  const removedSources = new Set(request.withdrawnSources);
  const superseded = new Set(request.superseded);
  const available = new Map<string, NonNullable<ReturnType<typeof memoryCandidate>>>();
  for (const row of rows) {
    if (!allowed.has(row.scope) || row.at > request.now) continue;
    // Withdrawing the correction is not an instruction to revive the old view.
    const item = memoryCandidate(row, removedSources);
    if (row.supersedes && (item || memoryCandidate(row))) superseded.add(row.supersedes);
    if (withdrawn.has(row.id)) continue;
    if (item) available.set(item.id, item);
  }

  const items = [...available.values()];
  for (const item of items) {
    if (!item.supersedes || !available.has(item.supersedes)) item.revisionReason = undefined;
  }
  const contested = new Set(items.filter(item => !superseded.has(item.id) &&
    (item.expiresAt === undefined || item.expiresAt > request.now)).map(item => item.counters));
  const lexical = lexicalScores(request.query, items.map(item => [item.text, item.conditions, item.revisionReason,
    ...item.sources.map(source => source.via === "paper" ? source.anchor.quote : source.quote)].join(" ")));
  const scores = new Map<string, number>();
  items.forEach((item, i) => {
    const focused = request.questionId && item.questionId === request.questionId;
    const pinned = request.includePreferences && item.kind === "preference" && item.scope === request.scope;
    const score = lexical[i].score;
    scores.set(item.id, (focused ? 2 : 0) + (pinned ? 1 : 0) + score / (1 + score));
  });
  // Follow only explicit, visible links. A newer judgment can use completely
  // different words than the original; the counterexample may match neither.
  const links = new Map<string, string[]>();
  for (const item of items) {
    for (const id of [item.supersedes, item.counters, item.supports]) {
      if (!id || !available.has(id)) continue;
      for (const [from, to] of [[item.id, id], [id, item.id]]) {
        const neighbors = links.get(from) ?? [];
        neighbors.push(to);
        links.set(from, neighbors);
      }
    }
  }
  let frontier = items.filter(item => scores.get(item.id)! > 0).map(item => item.id);
  while (frontier.length) {
    const next = new Set<string>();
    for (const id of frontier) {
      const related = scores.get(id)! * 0.8;
      for (const neighbor of links.get(id) ?? []) {
        if (scores.get(neighbor)! >= related) continue;
        scores.set(neighbor, related);
        next.add(neighbor);
      }
    }
    frontier = [...next];
  }

  const ranked = items.flatMap(item => {
    const relevance = scores.get(item.id)!;
    if (!relevance) return [];
    const status: MemoryItem["status"] = superseded.has(item.id) ? "superseded" :
      item.expiresAt !== undefined && item.expiresAt <= request.now ? "expired" :
      contested.has(item.id) ? "contested" : "current";
    const historical = status === "superseded" || status === "expired";
    if (historical && !request.history) return [];
    const ageDays = (request.now - item.at) / day;
    const horizon = item.kind === "task" || item.kind === "episode" ? 14 : 90;
    const freshness = item.kind === "preference" ? 1 : 0.6 + 0.4 / (1 + ageDays / horizon);
    const score = relevance * freshness * (historical ? 0.6 : 1) * (item.scope === request.scope ? 1 : 0.8);
    const visible = (id?: string) => id && available.has(id) ? id : undefined;
    const record = { ...item, status, supersedes: visible(item.supersedes),
      supports: visible(item.supports), counters: visible(item.counters) };
    return [{ score, record }];
  });
  ranked.sort((a, b) => b.score - a.score || b.record.at - a.record.at ||
    a.record.id.localeCompare(b.record.id));

  const records: (typeof ranked)[number]["record"][] = [];
  const measure = request.measure ?? ((text: string) => text.length);
  let context = "";
  for (const { record } of ranked) {
    const line = contextLine(record);
    const extended = context ? context + "\n" + line : line;
    if (measure(extended) > request.budget) continue;
    records.push(record);
    context = extended;
  }
  return { records, context, units: measure(context), omitted: ranked.length - records.length };
}

// The user or main model supplies the mechanism and its boundary. Only expose
// analogies anchored to both retrieved records; never treat them as evidence.
export function shortCircuit(recall: ReturnType<typeof recallMemory>,
  analogy: { from: string; to: string; similarity: string; boundary: string }) {
  const { from, to, similarity, boundary } = analogy;
  if (from === to || !similarity.trim() || !boundary.trim()) return null;
  if (![from, to].every(id => recall.records.some(row => row.id === id && row.status === "current"))) return null;
  return { kind: "analogy" as const, from, to, similarity, boundary };
}

type Sample = {
  sources: readonly string[]; injected: readonly string[]; current: readonly string[];
  units: number; inputTokens?: number; firstReplyMs?: number;
};

// Pair runs of the same question, scope and model; absent Pi telemetry stays
// unknown. "current" is the set presented as current, not the whole timeline.
export function compareMemoryRuns(pairs: readonly {
  expectedSources: readonly string[]; relevant: readonly string[]; obsolete: readonly string[];
  short: Sample; long: Sample;
}[]) {
  function summarize(side: "short" | "long") {
    let hits = 0, expected = 0, stale = 0, unrelated = 0, injected = 0, units = 0;
    let inputTokens = 0, firstReplyMs = 0, measured = 0;
    for (const pair of pairs) {
      const run = pair[side];
      const gold = new Set(pair.expectedSources);
      expected += gold.size;
      for (const source of gold) if (run.sources.includes(source)) hits++;
      stale += run.current.filter(id => pair.obsolete.includes(id)).length;
      unrelated += run.injected.filter(id => !pair.relevant.includes(id)).length;
      injected += run.injected.length;
      units += run.units;
      if ([pair.short, pair.long].every(sample => sample.inputTokens !== undefined && sample.firstReplyMs !== undefined)) {
        inputTokens += run.inputTokens!;
        firstReplyMs += run.firstReplyMs!;
        measured++;
      }
    }
    return { hits, expected, recall: expected ? hits / expected : null, stale, unrelated, injected, units,
      measured, meanInputTokens: measured ? inputTokens / measured : null,
      meanFirstReplyMs: measured ? firstReplyMs / measured : null };
  }
  return { short: summarize("short"), long: summarize("long") };
}

const kindNames: Record<MemoryKind,string> = {
  idea:"个人想法", preference:"长期偏好", opinion:"小Z观点", ability:"作答表现",
  claim:"文献命题", observation:"实验观察", task:"任务进展", episode:"学习经历",
};
const statusNames: Record<MemoryItem["status"],string> = {
  current:"现行", superseded:"已修订", contested:"有反证，待核", expired:"已过期",
  withdrawn:"已撤回", unsupported:"来源失效",
};

// Readable export only. Never parse this derived view back into an editable
// draft. The host supplies the authorized projection, not a global ledger.
export function memoryMarkdown(item: MemoryItem, visible: readonly MemoryItem[], context: {
  project?: string; question?: string; revisionReason?: string;
} = {}) {
  const readable = (row: MemoryItem) => row.status !== "withdrawn" && row.status !== "unsupported";
  if (!readable(item)) return "";
  const records = new Map(visible.filter(readable).map(row => [row.id,row]));
  records.set(item.id,item);
  const chain = [item];
  const seen = new Set([item.id]);
  let cursor = item;
  while (cursor.supersedes) {
    const prior = records.get(cursor.supersedes);
    if (!prior || seen.has(prior.id)) break;
    seen.add(prior.id);
    chain.unshift(prior);
    cursor = prior;
  }
  // Do not silently choose one branch when two revisions disagree.
  cursor = item;
  while (cursor.status === "superseded") {
    const children = [...records.values()].filter(row => row.supersedes === cursor.id);
    if (children.length !== 1 || seen.has(children[0].id)) break;
    cursor = children[0];
    seen.add(cursor.id);
    chain.push(cursor);
  }
  const label = kindNames[item.kind];
  const metadata = {
    项目:context.project, 问题:context.question, 类型:label, 作者:item.author, 状态:statusNames[item.status],
    时间:new Date(item.at).toISOString(), 记录:item.id, 来源:item.sourceId,
  };
  const lines = ["---"];
  for (const [field,value] of Object.entries(metadata)) {
    if (value) lines.push(field + ": " + JSON.stringify(value));
  }
  const heading = (context.question || item.text).replace(/\s+/gu," ").slice(0,72);
  lines.push("---", "", "# " + label + " · " + heading);
  if (context.project) lines.push("", "所属项目：" + context.project.replace(/\s+/gu," "));
  const quote = (text: string) => "> " + text.replace(/\r?\n/g,"\n> ");
  for (const [index,row] of chain.entries()) {
    const previous = chain[index-1];
    const state = statusNames[row.status];
    if (previous) {
      const reason = row.revisionReason || (row.id === item.id ? context.revisionReason : undefined);
      lines.push("", "### 修订理由", "", reason ? quote(reason) : "未单独记录。");
      for (const related of records.values()) {
        if (related.counters !== previous.id && related.supports !== row.id) continue;
        if (related.status !== "current" && related.status !== "contested") continue;
        const relation = related.counters === previous.id ? "反例" : "支持依据";
        lines.push("", relation + "（" + related.author + "）", "", quote(related.quote));
      }
    }
    const title = row.status === "current" ? "现行表述" :
      !index && chain.length > 1 ? "原始表述 · " + state : state;
    lines.push("", "## " + title, "", row.author + " · " + new Date(row.at).toISOString().slice(0,10), "", quote(row.text));
    if (row.conditions) lines.push("", "适用条件", "", quote(row.conditions));
    if (row.quote && row.quote !== row.text) lines.push("", "来源原话", "", quote(row.quote));
    if (row.anchor) {
      lines.push("", "原文：第 " + row.anchor.page + " 页 · 版本 " + row.anchor.revision +
        " · 资料 " + row.anchor.resourceId);
    } else if (row.turnId || row.taskId) {
      lines.push("", row.turnId ? "发言位置：" + row.conversationId + " / " + row.turnId : "任务来源：" + row.taskId);
    }
  }
  if (cursor.status === "superseded") lines.push("", "当前范围内无法确定唯一的现行版本。");
  return lines.join("\n") + "\n";
}
