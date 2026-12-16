import { randomUUID } from "node:crypto";
import type { MemoryAction, MemoryHost, MemoryInput, MemoryItem, MemoryRange, MemorySnapshot } from "../../contracts/v05.ts";
import { memoryMarkdown, recallMemory, supportedMemoryIds } from "../../intelligence/memory.ts";
import type { HistoryStore } from "../../runtime/history.ts";
import type { Workspace } from "../workspace/index.ts";
import { openArchive, readExport, writeExport, type Ledger } from "./archive.ts";
import { evidenceReader, projectionReader, type AllowSource } from "./evidence.ts";

type MemoryService = MemoryHost & {
  refreshLabels(spaceId:string):Promise<void>;
  context(id: string, query: string, budget: number, history?: boolean, questionId?: string): Promise<string>;
  project(id: string, query: string, budget: number, history: boolean, questionId: string | undefined,
    measure: (text: string) => number, allowSource: AllowSource, excludeTurnId?: string): Promise<{ context: string; ids: string[]; permitted: Set<string> }>;
  permittedIds(id: string, allowSource: AllowSource): Promise<Set<string>>;
};
type Observation = Parameters<typeof recallMemory>[0][number];

function visibleLinks(item: MemoryItem, ids: Set<string>) {
  const result = { ...item };
  for (const key of ["supersedes", "supports", "counters"] as const) {
    if (!ids.has(result[key] ?? "")) delete result[key];
  }
  return result;
}

export function openMemory(
  store: HistoryStore, workspace: Workspace, dataDir: string,
  pickDirectory: (mode: "import" | "export") => Promise<string | null>,
): MemoryService {
  const { db } = store;
  const archive = openArchive(dataDir, db);
  const verify = evidenceReader(store, workspace, dataDir);
  const previews = new Map<string, string>();

  function access(id: string) {
    store.conversation(id);
    const settings = db.prepare("SELECT settings FROM memory_ranges WHERE conversation=?").get(id);
    const range: MemoryRange = settings ? JSON.parse(String(settings.settings)) : { mode: "current" };
    const domains = store.domainIds(id);
    // Limit file reads before retrieving any snippets, titles or relationship endpoints.
    const rows = db.prepare(`
      SELECT c.id, c.scope->>'kind' AS kind, c.scope->>'id' AS space
      FROM active_conversations c JOIN active_conversations home ON home.id=?
      LEFT JOIN memory_ranges r ON r.conversation=c.id
      WHERE (c.id=home.id OR coalesce(r.settings->>'mode','current')!='isolated')
      AND CASE ?
        WHEN 'isolated' THEN c.id=home.id
        WHEN 'global' THEN 1
        WHEN 'selected' THEN c.id IN (SELECT value FROM json_each(?))
        WHEN 'current' THEN c.id=home.id OR (c.moved=0 AND (
          (home.scope->>'kind'!='free'
           AND c.scope->>'kind'=home.scope->>'kind' AND c.scope->>'id'=home.scope->>'id')
          OR (c.scope->>'kind'='domain' AND c.scope->>'id' IN (SELECT value FROM json_each(?)))))
      END`).all(id, range.mode, JSON.stringify(range.mode === "selected" ? range.conversationIds : []),
        JSON.stringify(domains));
    const inherited = new Set(rows.filter(row => row.kind === "domain" && domains.includes(String(row.space)))
      .map(row => String(row.id)));
    return { range, owners: rows.map(row => String(row.id)), inherited };
  }

  function writable(id: string) {
    if (store.conversation(id) === "read") throw new Error("仅阅读权限下不能更改记忆文件。");
  }

  async function collect(id: string, inspect?: ReturnType<typeof projectionReader>, excludeTurnId?: string) {
    const { range, owners, inherited } = access(id);
    // Apply the same provenance checks to the memory panel and exports as
    // to model input. A shared note must not reveal a private paper by proxy.
    const view = inspect ?? projectionReader(store, id);
    const ledgers = await Promise.all(owners.map(archive.load));
    const retired = new Set(ledgers.flatMap(ledger => ledger.retired));
    const observations: Observation[] = [];
    const inputs = new Map<string, string[]>();
    const items: MemoryItem[] = [];
    const now = Date.now();
    for (const ledger of ledgers) {
      for (const entry of ledger.items) {
        if (excludeTurnId && entry.turnId === excludeTurnId) continue;
        const { conversationId, at, quote, sourceId } = entry;
        // A private or superseded paper must not be opened just to validate
        // a memory on behalf of a conversation that cannot use that paper.
        if (entry.anchor && !view.permitted(conversationId, entry.anchor)) continue;
        // A restored excerpt is readable, but is not evidence until its original is available.
        const result = ledger.revoked.includes(sourceId) ? null :
          await verify(conversationId, entry, entry.id, at, quote).catch(() => null);
        if (!result || result.item.sourceId !== sourceId || result.item.questionId !== entry.questionId) {
          if (!inspect && conversationId === id) items.push({ ...entry, status: "unsupported" });
          continue;
        }
        const { item, observation } = result;
        const dependencies = view.dependenciesOf(item, result.turn, result.refs);
        if (dependencies === null || item.at > now) continue;
        inputs.set(item.id, dependencies);
        observations.push(observation);
        if (retired.has(item.id)) item.status = "superseded";
        else if (item.expiresAt !== undefined && item.expiresAt <= now) item.status = "expired";
        items.push(item);
      }
    }
    const supported = supportedMemoryIds(inputs);
    const readable = items.filter(item => supported.has(item.id) || item.status === "unsupported");
    const ids = new Set(readable.map(item => item.id));
    const contested = new Set(readable.filter(item => item.status === "current").map(item => item.counters));
    for (const item of readable) {
      if (item.status === "current" && contested.has(item.id)) item.status = "contested";
    }
    const visible = readable.map(item => visibleLinks(item, ids));
    function recall(query: string, budget: number, history: boolean, questionId?: string, measure?: (text: string) => number) {
      const candidates = observations.filter(row => supported.has(row.id) &&
        (questionId === undefined || row.questionId === questionId));
      return recallMemory(candidates, { query, budget, measure, history, questionId, now, scope: id, additionalScopes: owners,
        superseded: [...retired], includePreferences: !history });
    }
    const permitted=new Set(visible.filter(item => supported.has(item.id) &&
      (item.status === "current" || item.status === "contested")).map(item => item.id));
    return { range, owners, inherited, ledgers, items: visible, recall, permitted };
  }

  async function memory(id: string, query = ""): Promise<MemorySnapshot> {
    const { range, items, inherited, recall } = await collect(id);
    const changes: MemorySnapshot["changes"] = [];
    for (const item of items) {
      if (inherited.has(item.conversationId)) {
        item.inherited = true;
        continue;
      }
      const after = await archive.draft(item);
      if (after === undefined || after === item.text) continue;
      previews.set(id + ":" + item.id, after);
      changes.push({ id: item.id, before: item.text, after });
    }
    if (!query.trim()) return { range, items: items.reverse().sort((a, b) => b.at - a.at), changes };
    const byId = new Map(items.map(item => [item.id, item]));
    const matches = recall(query, Infinity, true).records.map(row => byId.get(row.id)!);
    return { range, items: matches, changes };
  }

  async function save(owner: string, input: MemoryInput, visible: MemoryItem[]) {
    writable(owner);
    for (const link of [input.supersedes, input.supports, input.counters]) {
      if (link && !visible.some(item => item.id === link)) throw new Error("所关联的记忆不在当前范围内。");
    }
    const { item } = await verify(owner, input, randomUUID(), Date.now());
    const ledger = await archive.load(owner);
    if (ledger.revoked.includes(item.sourceId)) throw new Error("这份来源已撤销。");
    const retired = input.supersedes ? [...ledger.retired, input.supersedes] : ledger.retired;
    await archive.commit(owner, { ...ledger, items: [...ledger.items, item], retired });
    store.touch(owner, "记忆中心");
  }

  async function transfer(id: string, mode: "import" | "export") {
    const directory = await pickDirectory(mode);
    if (!directory) return;
    writable(id);
    const { items, owners, ledgers } = await collect(id);
    if (mode === "export") {
      const available=items.filter(item=>item.status!=="unsupported" && item.status!=="withdrawn");
      const ids = new Set(available.map(item => item.id));
      const records=available.map(item=>visibleLinks(item,ids));
      const markdown=records.map(item=>memoryMarkdown(item,records,archive.labels(item))).join("\n\n");
      await writeExport(directory, {
        items:records, withdrawn: ledgers.flatMap(ledger => ledger.withdrawn),
        revoked: ledgers.flatMap(ledger => ledger.revoked),
        retired: ledgers.flatMap(ledger => ledger.retired).filter(previous => ids.has(previous)),
      },markdown);
      return;
    }
    const incoming = await readExport(directory);
    if (!owners.includes(id)) throw new Error("请先把当前会话加入指定范围。");
    const home=store.scope(id);
    const known = new Set(items.map(item => item.id));
    const withdrawn = new Set([...ledgers.flatMap(l=>l.withdrawn), ...incoming.withdrawn]);
    const restoredByOwner=new Map<string,MemoryItem[]>();
    for (const record of incoming.items) {
      // An export can include live projections from a linked domain. They
      // already exist at their origin and need no write access to that domain.
      if (known.has(record.id) || withdrawn.has(record.id)) continue;
      let owner=id;
      if(record.conversationId!==id && db.prepare("SELECT id FROM conversations WHERE id=?").get(record.conversationId)){
        const origin=store.scope(record.conversationId);
        if(!owners.includes(record.conversationId) || home.kind!=="project" || origin.kind!=="project" || home.id!==origin.id){
          throw Error("只能迁回原会话或同项目内允许访问的会话。");
        }
        owner=record.conversationId;
      }
      writable(owner);
      known.add(record.id);
      const restored=restoredByOwner.get(owner)??[];
      restored.push({ ...record, conversationId: owner });
      restoredByOwner.set(owner,restored);
    }
    // Never let an older backup replace local records or cancel local withdrawals.
    for(const [owner,restored] of restoredByOwner){
      const ledger=await archive.load(owner);
      await archive.commit(owner,{
        items:[...ledger.items,...restored],
        withdrawn:[...new Set([...ledger.withdrawn,...incoming.withdrawn.filter(key=>!known.has(key))])],
        retired:[...new Set([...ledger.retired,...incoming.retired.filter(key=>restored.some(item=>item.id===key))])],
        revoked:[...new Set([...ledger.revoked,...incoming.revoked.filter(key=>!items.some(item=>item.sourceId===key))])],
      });
    }
    store.touch(id, "记忆中心");
  }

  async function update(id: string, action: MemoryAction) {
    store.conversation(id);
    if (action.type === "setRange") {
      const { range } = action;
      if (range.mode === "selected") {
        for (const target of range.conversationIds) store.conversation(target);
      } else if (!["isolated", "global", "current"].includes(range.mode)) throw new Error("未知的记忆范围。");
      db.prepare("INSERT OR REPLACE INTO memory_ranges VALUES(?,?)").run(id, JSON.stringify(range));
    } else if (action.type === "rebuild") {
      archive.rebuild();
    } else {
      writable(id);
      if (action.type === "import" || action.type === "export") {
        await transfer(id, action.type);
      } else {
        const { items, owners, inherited } = await collect(id);
        if (action.type === "save") {
          if (!owners.includes(id)) throw new Error("请先把当前会话加入指定范围。");
          if (items.some(item => item.id === action.item.supersedes && inherited.has(item.conversationId))) {
            throw new Error("请在原领域中修订共享记忆。");
          }
          await save(id, action.item, items);
        } else {
          const item = items.find(row => action.type === "revokeSource"
            ? row.sourceId === action.sourceId : "id" in action && row.id === action.id);
          if (!item) throw new Error("当前范围内找不到这条记忆。");
          const owner = item.conversationId;
          if (inherited.has(owner)) throw new Error("请在原领域中修改共享记忆。");
          writable(owner);
          const ledger = await archive.load(owner);
          if (action.type === "revokeSource") {
            await archive.commit(owner, { ...ledger, revoked: [...ledger.revoked, item.sourceId] });
          } else if (action.type === "withdraw") {
            const draft = await archive.draft(item);
            if (draft !== undefined && draft !== item.text) throw new Error("请先处理外部修改，再撤回记忆。");
            await archive.commit(owner, { ...ledger, items: ledger.items.filter(row => row.id !== item.id),
              withdrawn: [...ledger.withdrawn, item.id] });
            if (draft !== undefined) await archive.finishDraft(item, draft, true);
          } else if (action.type === "acceptEdit" || action.type === "discardEdit") {
            const key = id + ":" + item.id;
            const preview = previews.get(key);
            if (preview === undefined || preview !== await archive.draft(item)) throw new Error("请刷新后核对最新修改。");
            if (action.type === "acceptEdit") {
              const revision = { ...item, text: preview, supersedes: item.id };
              if (item.kind === "idea" || item.kind === "preference") delete revision.turnId;
              await save(owner, revision, items);
            }
            await archive.finishDraft(item, preview, false);
            previews.delete(key);
          }
        }
      }
    }
    return memory(id);
  }

  // Two simultaneous confirmations must not replace one another's ledger.
  let writes = Promise.resolve();
  return {
    memory,
    async refreshLabels(spaceId:string){
      for(const row of db.prepare("SELECT id FROM conversations WHERE scope->>'id'=?").all(spaceId)){
        const owner=String(row.id);
        await archive.directoryGuide(owner,await archive.load(owner));
      }
    },
    updateMemory(id, action) {
      const pending = writes.then(() => update(id, action));
      writes = pending.then(() => {}, () => {});
      return pending;
    },
    async context(id, query, budget, history = false, questionId) {
      const { recall } = await collect(id, projectionReader(store, id));
      return recall(query, budget, history, questionId).context;
    },
    async project(id, query, budget, history, questionId, measure, allowSource, excludeTurnId) {
      const { recall, permitted } = await collect(id, projectionReader(store, id, allowSource), excludeTurnId);
      const { context, records } = recall(query, budget, history, questionId, measure);
      return { context, ids: records.map(record => record.id), permitted };
    },
    async permittedIds(id, allowSource) {
      return (await collect(id, projectionReader(store, id, allowSource))).permitted;
    },
  };
}
