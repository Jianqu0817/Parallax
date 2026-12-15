import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import type { LibraryHost, SourceRef, DocumentInfo, PaperCard, Evidence, SearchInput } from "../contracts/v02.ts";
import type { Anchor, SourceInfo, Turn } from "../contracts/v0.ts";
import type { RC2Host } from "../contracts/rc2.ts";
import { buildCard, comparisonContext, retrieve, verifyCard } from "../intelligence/index.ts";
import type { SourceToolkit } from "./tools.ts";
import { PageIndex } from "../services/search/index.ts";
import type { HistoryStore } from "./history.ts";
import type { Workspace } from "../services/workspace/index.ts";
import type { HostOptions } from "./index.ts";

export interface AuthorizedScope {
  docs: DocumentInfo[];
  explicit: boolean;
  disabled: boolean;
  unavailableCount: number;
}

export interface RecentSourceContext {
  activeDocs: DocumentInfo[];
  versionChanged: boolean;
  hadUnavailable: boolean;
}

const same = (a: SourceRef,b: SourceRef) => a.resourceId === b.resourceId && a.revision === b.revision;
const format = (title: string) => extname(title).toLowerCase() === ".pdf" ? "pdf" : "text";
async function* files(path: string): AsyncGenerator<string> {
  const info = await lstat(path);
  if (info.isSymbolicLink()) return;
  if (info.isFile()) {
    if (/\.(md|txt|pdf)$/i.test(path)) yield path;
    return;
  }
  for (const entry of await readdir(path, {withFileTypes:true})) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.isSymbolicLink()) continue;
    if (entry.isDirectory() || entry.isFile()) yield* files(join(path,entry.name));
  }
}

export function openLibrary(options: HostOptions, store: HistoryStore, workspace: Workspace) {
  const { db } = store;
  const index = new PageIndex(options.dataDir);
  db.exec(`
    CREATE TABLE IF NOT EXISTS roots(conversation TEXT, path TEXT, PRIMARY KEY(conversation,path));
    CREATE TABLE IF NOT EXISTS editions(
      conversation TEXT, resource TEXT, revision TEXT, path TEXT, stamp TEXT, info TEXT, current INTEGER,
      PRIMARY KEY(conversation,resource,revision));
    CREATE INDEX IF NOT EXISTS by_path ON editions(conversation,path,current);
  `);
  function library(id: string): DocumentInfo[] {
    store.conversation(id);
    const docs: DocumentInfo[] = db.prepare(`SELECT conversation,info,current FROM editions
      WHERE conversation IN (?,?) AND resource NOT IN (SELECT resource FROM revoked_sources) ORDER BY rowid DESC`)
      .all(id,store.projectLibrary(id)??null).map(row=>({...JSON.parse(String(row.info)),current:!!row.current,
        grant:row.conversation===id?"conversation":"project"}));
    for (const legacy of store.listSources(id)) {
      if (!docs.some(doc => doc.resourceId===legacy.resourceId) && !revoked(legacy.resourceId)) {
        docs.push({...legacy, stage:"registered",current:true,format:format(legacy.title),indexedPages:0});
      }
    }
    return docs;
  }
  const revoked=(resource:string)=>!!db.prepare("SELECT 1 FROM revoked_sources WHERE resource=?").get(resource);
  function owner(id:string,doc:DocumentInfo) {
    return doc.grant==="project" ? store.projectLibrary(id)! : id;
  }
  async function bind(id: string, path: string, refresh: boolean): Promise<DocumentInfo | null> {
    const info = await lstat(path);
    if (!info.isFile() || await realpath(path) !== path) throw new Error("资料路径已变化，请重新选择。");
    const stamp = info.size + ":" + info.mtimeMs;
    const old = db.prepare("SELECT * FROM editions WHERE conversation=? AND path=? AND current=1").get(id,path);
    if(old && revoked(String(old.resource))) {
      if(refresh) return null;
      db.prepare("UPDATE editions SET current=0 WHERE conversation=? AND path=?").run(id,path);
      return bind(id,path,false);
    }
    const previous: DocumentInfo | undefined = old ? JSON.parse(String(old.info)) : undefined;
    if (previous && old?.stamp === stamp && previous.stage !== "failed") {
      return refresh ? null : previous;
    }
    const resourceId = old && existsSync(join(options.dataDir,"sources",String(old.resource)+".json"))
      ? String(old.resource) : undefined;
    let doc: DocumentInfo;
    try {
      const source = await workspace.bind(id,path,resourceId);
      const blocks = await workspace.blocks(id,source);
      await index.put(id,source,blocks);
      doc = {...source, stage:blocks.length ? "indexed":"registered", format:format(source.title),
        indexedPages:blocks.length, current:true,
        status: blocks.length < source.pages ? `${source.pages-blocks.length} 页无文字层，可查看页图；未作 OCR。` : undefined};
    } catch (error) {
      const reason = error instanceof Error ? error.message : "登记失败";
      if (previous && previous.stage !== "failed") {
        // A failed refresh is not a new edition. Preserve citations and retry next time.
        const status = "更新失败，仍使用上次成功导入的版本：" + reason;
        db.prepare("UPDATE editions SET info=?,stamp='' WHERE conversation=? AND resource=? AND revision=?")
          .run(JSON.stringify({ ...previous, status }), id, previous.resourceId, previous.revision);
        return { ...previous, stage: "failed", status };
      }
      if (previous && old?.stamp === stamp) return refresh ? null : previous;
      doc = {resourceId:resourceId ?? randomUUID(),revision:randomUUID(),title:basename(path),pages:0,format:format(path),stage:"failed",
        status:reason,indexedPages:0,current:true};
    }
    db.prepare("UPDATE editions SET current=0 WHERE conversation=? AND path=?").run(id,path);
    db.prepare("INSERT INTO editions VALUES (?,?,?,?,?,?,1)").run(id,doc.resourceId,doc.revision,path,stamp,JSON.stringify(doc));
    return doc;
  }
  async function verify(id:string, allowed:SourceRef[], evidence:Evidence[]) {
    for (const {anchor} of evidence) {
      if (!allowed.some(source=>same(source,anchor))) throw new Error("证据超出本次授权版本。");
      await workspace.verify(id,anchor);
    }
  }
  async function searchSources(id: string, {query,sources}: SearchInput, rankAcrossLibrary = false) {
    const start=performance.now();
    const allowed = library(id).filter(doc=> doc.stage!=="failed" &&
      (sources.length ? sources.some(s=>same(s,doc)) : doc.current));
    for(const doc of allowed.filter(d=>d.stage==="registered" && !d.grant && d.pages)) {
      await index.put(id,doc,await workspace.blocks(id,doc));
    }
    const blocks = await index.candidates([...new Set(allowed.map(doc=>owner(id,doc)))],allowed,query);
    const recalled=performance.now();
    const result = retrieve({query, sources: rankAcrossLibrary ? [] : sources, blocks});
    const ranked=performance.now();
    await verify(id,allowed,result.evidence);
    options.onTiming?.({recallMs:recalled-start,rankMs:ranked-recalled,verifyMs:performance.now()-ranked,candidates:blocks.length});
    return result;
  }
  const api: LibraryHost & Pick<RC2Host,"findInSource"|"revokeSource"> = {
    async library(id) { return library(id); },
    async importSources(id,mode,grant="conversation") {
      store.conversation(id);
      const target=grant==="project" ? store.projectLibrary(id,true) : id;
      if(!target) throw Error("只有项目会话可以授权给项目资料库。");
      const roots = mode==="refresh"
        ? db.prepare("SELECT conversation,path FROM roots WHERE conversation IN (?,?)").all(id,store.projectLibrary(id)??null)
          .map(row=>({path:String(row.path),ownerId:String(row.conversation)}))
        : (await options.pickPaths?.(mode) ?? []).map(path=>({path,ownerId:target}));
      const changes:DocumentInfo[] = [];
      for (const {path,ownerId} of roots) {
        if (!existsSync(path)) continue;
        const root = await realpath(path);
        if (mode==="refresh" && root!==path) continue;
        db.prepare("INSERT OR IGNORE INTO roots VALUES(?,?)").run(ownerId,root);
        for await (const file of files(root)) {
          const doc = await bind(ownerId,file,mode==="refresh");
          if (doc) changes.push({...doc,grant:ownerId===id?"conversation":"project"});
        }
      }
      if (mode==="refresh") {
        for (const row of db.prepare("SELECT conversation,path FROM editions WHERE conversation IN (?,?) AND current=1").all(id,store.projectLibrary(id)??null)) {
          if (!existsSync(String(row.path))) db.prepare("UPDATE editions SET current=0 WHERE conversation=? AND path=?").run(row.conversation,row.path);
        }
      }
      if(changes.length) store.touch(id,changes[0].title);
      return changes;
    },
    async revokeSource(id,resourceId) {
      if(!library(id).some(doc=>doc.resourceId===resourceId)) throw Error("未授权的资料。");
      db.prepare("INSERT OR IGNORE INTO revoked_sources VALUES(?)").run(resourceId);
    },
    async findInSource(id,ref,query) {
      const source=library(id).find(doc=>same(doc,ref));
      if(!source || !query.trim()) throw Error("请指定已授权的资料和查找文字。");
      const blocks=await workspace.blocks(id,source);
      const hits:Anchor[]=[];
      const pages=new Set(blocks.map(block=>block.page));
      const unavailablePages:number[]=[];
      for(let page=1;page<=source.pages;page++) if(!pages.has(page)) unavailablePages.push(page);
      for(const block of blocks) {
        const match=block.text.toLowerCase().indexOf(query.toLowerCase());
        if(match>=0) hits.push({resourceId:source.resourceId,revision:source.revision,page:block.page,
          quote:block.text.slice(match,match+query.length)});
      }
      return {hits,unavailablePages};
    },
    pageView: (id,ref) => workspace.pageView(id,ref),
    selectRegion: (id,ref,region) => workspace.selectRegion(id,ref,region),
    searchSources,
    async paperCard(id,ref,action,correction) {
      const source = library(id).find(doc=>same(doc,ref) && doc.stage!=="failed");
      if(!source) throw new Error("当前会话无此资料版本。");
      const ownerId=owner(id,source);
      const dir = join(options.dataDir,"视差手稿","知识",ownerId);
      const file = join(dir,source.resourceId+"."+source.revision+".json");
      const previous:PaperCard|null = existsSync(file) ? JSON.parse(await readFile(file,"utf8")) : null;
      if(action==="read") return previous;
      if(store.conversation(id)==="read") throw new Error("仅阅读权限下不能保存论文卡。");
      if(action==="correct" && !correction?.trim()) throw new Error("请填写纠正说明。");
      const deep = source.stage==="deep" || source.stage==="verified";
      if(action==="verify" && (!deep || !previous)) throw Error("请先深读，再核对正文引文。");
      const depth = action==="deep" || (deep && action!=="initial") ? "deep":"initial";
      const blocks=await workspace.blocks(id,source);
      const card = (action==="correct" || action==="verify") && previous ? previous :
        buildCard({source, blocks, depth});
      await verify(id,[source],card.evidence);
      let stage:DocumentInfo["stage"]=depth;
      if(action==="verify"){
        const result=verifyCard(card,blocks);
        card.limitations=result.limitations;
        if(result.verified) stage="verified";
      }
      card.correction = correction?.trim() || previous?.correction;
      await mkdir(dir,{recursive:true});
      await writeFile(file,JSON.stringify(card,null,2));
      db.prepare("UPDATE editions SET info=? WHERE conversation=? AND resource=? AND revision=?")
        .run(JSON.stringify({...source,stage}),ownerId,source.resourceId,source.revision);
      return card;
    },
  };
  function autoSources(turn:Turn) {
    if(turn.sources!==undefined || turn.selection) return turn.sources;
    const query=turn.text.toLowerCase().replaceAll("_"," ");
    const selected=library(turn.conversationId).filter(d=>d.current && d.stage!=="failed");
    if(!selected.length) return undefined;
    if(/全库|整个.{0,4}库|所有论文|全部资料|不限定|不要限定/.test(query)) return [];
    // A shared title prefix (e.g. "Streaming", "Online") is not a document name.
    const titles=selected.map(doc=>{
      const title=doc.title.replace(/\.[^.]+$/,"").replaceAll("_"," ").toLowerCase();
      const arxiv=title.match(/^\d{4}\.\d+/)?.[0];
      const body=title.slice(arxiv?.length??0).trim();
      return {doc,arxiv,body,first:body.split(/[ :：]/)[0]};
    });
    const words=new Set(query.match(/[a-z0-9-]+/g));
    const matches=titles.filter(({arxiv,body,first})=>{
      if(arxiv && query.includes(arxiv)) return true;
      if(body.length>first.length && query.includes(body)) return true;
      if(first.length<3 || titles.some(t=>t.first===first && t.body!==body)) return false;
      return words.has(first) || (/[\u4e00-\u9fff]/.test(first) && query.includes(first));
    });
    if(matches.length) return matches.map(({doc:{resourceId,revision}})=>({resourceId,revision}));
    if(/论文|文献|资料|原文|页码|附件|检索|出处|依据|作者|第\s*\d+\s*页|表\s*\d|图\s*\d|\b(?:arxiv|paper|pdf|table|figure|citation|dataset|benchmark)\b/i.test(query)) return "implicit";
    return undefined;
  }

  function authorizedScope(turn: Turn): AuthorizedScope {
    if (turn.sources?.length === 0) return { docs: [], explicit: true, disabled: true, unavailableCount: 0 };
    const all = library(turn.conversationId).filter(d => d.stage !== "failed");
    const selection = turn.selection;
    const findDoc = (ref: SourceRef) => all.find(d => same(d, ref));
    const docs: DocumentInfo[] = [];
    const seen = new Set<string>();
    const add = (doc: DocumentInfo | undefined) => {
      if (!doc) return;
      const key = doc.resourceId + "\n" + doc.revision;
      if (seen.has(key)) return;
      seen.add(key);
      docs.push(doc);
    };
    if (turn.sources !== undefined) {
      let unavailableCount = 0;
      for (const ref of turn.sources) {
        const doc = findDoc(ref);
        if (doc) add(doc);
        else unavailableCount++;
      }
      return { docs, explicit: true, disabled: false, unavailableCount };
    }
    if (selection) {
      add(findDoc(selection));
      return { docs, explicit: true, disabled: false, unavailableCount: 0 };
    }
    const inferred = autoSources(turn);
    if (Array.isArray(inferred) && inferred.length) {
      for (const ref of inferred) add(findDoc(ref));
    } else if (inferred !== undefined) {
      for (const doc of all) if (doc.current) add(doc);
    } else {
      // No new material request. Only expose the immediately adjacent
      // provenance for optional verification, never pre-search the old claim.
      for (const doc of recentContext(turn)?.activeDocs ?? []) add(doc);
    }
    return { docs, explicit: false, disabled: false, unavailableCount: 0 };
  }

  function recentContext(turn: Turn): RecentSourceContext | undefined {
    if (turn.sources?.length === 0 || turn.selection) return undefined;
    const prior = db.prepare(`SELECT id,input FROM turns WHERE conversation=?
      AND rowid<(SELECT rowid FROM turns WHERE id=?) ORDER BY rowid DESC LIMIT 1`)
      .get(turn.conversationId, turn.turnId);
    if (!prior) return undefined;
    const priorTurn = JSON.parse(String(prior.input)) as Turn;
    if (priorTurn.sources?.length === 0) return undefined;
    const priorRefs: SourceRef[] = [];
    const seen = new Set<string>();
    const pushRef = (ref: SourceRef | undefined) => {
      if (!ref?.resourceId || !ref?.revision) return;
      const key = ref.resourceId + "\n" + ref.revision;
      if (seen.has(key)) return;
      seen.add(key);
      priorRefs.push({ resourceId: ref.resourceId, revision: ref.revision });
    };
    pushRef(priorTurn.selection);
    for (const ref of priorTurn.sources ?? []) pushRef(ref);
    const emitted = db.prepare(`SELECT DISTINCT body->>'$.anchor.resourceId' AS resourceId,
      body->>'$.anchor.revision' AS revision FROM events WHERE turn=? AND body->>'type'='source'`).all(prior.id);
    for (const row of emitted) {
      if (row.resourceId && row.revision) {
        pushRef({ resourceId: String(row.resourceId), revision: String(row.revision) });
      }
    }
    if (!priorRefs.length) return undefined;
    const liveAll = library(turn.conversationId).filter(d => d.stage !== "failed");
    const requested = autoSources(turn);
    const activeDocs: DocumentInfo[] = [];
    let versionChanged = false;
    let hadUnavailable = false;
    for (const ref of priorRefs) {
      if (Array.isArray(requested) && requested.length && !requested.some(r => r.resourceId === ref.resourceId)) continue;
      const active = liveAll.find(doc => doc.current && same(doc, ref));
      if (active) {
        activeDocs.push(active);
      } else if (liveAll.some(doc => doc.resourceId === ref.resourceId && doc.current)) {
        versionChanged = true;
      } else {
        hadUnavailable = true;
      }
    }
    return { activeDocs, versionChanged, hadUnavailable };
  }

  async function inspectCard(conversationId: string, ref: SourceRef, depth: "initial" | "deep"): Promise<{ source: DocumentInfo; card: PaperCard }> {
    const source = library(conversationId).find(doc => same(doc, ref) && doc.stage !== "failed");
    if (!source) throw new Error("当前会话无此授权资料版本。");
    const saved = await api.paperCard(conversationId, ref, "read");
    const alreadyDeep = source.stage === "deep" || source.stage === "verified";
    const card = saved && (depth === "initial" || alreadyDeep) ? saved :
      buildCard({ source, blocks: await workspace.blocks(conversationId, source), depth });
    if (saved?.correction && !card.correction) card.correction = saved.correction;
    await verify(conversationId, [source], card.evidence);
    return { source, card };
  }

  async function searchTurn(turn: Turn) {
    if (turn.sources?.length === 0 || (turn.selection && !turn.sources)) return;
    const scope = autoSources(turn);
    if (scope === undefined) return;
    const sources = scope === "implicit" ? [] : scope.map(({resourceId, revision}) => ({resourceId, revision}));
    const result = await api.searchSources(turn.conversationId, { query: turn.text, sources });
    if (turn.sources && new Set(sources.map(ref => JSON.stringify(ref))).size === 2) {
      const cards: PaperCard[] = [];
      const unavailable: string[] = [];
      for (const doc of authorizedScope(turn).docs) {
        try {
          cards.push((await inspectCard(turn.conversationId, doc, "deep")).card);
        } catch {
          unavailable.push("资料版本 " + doc.revision + " 的概览不可用，请按实际可用页查证。");
        }
      }
      const comparison = comparisonContext(result, cards);
      comparison.limitations.push(...unavailable);
      return { result: comparison };
    }
    return { result };
  }

  function sourceToolkit(
    turn: Turn, initial: AuthorizedScope, signal: AbortSignal,
    emitSource: (anchor: Anchor) => void, initialEvidence: Evidence[] = [],
  ): SourceToolkit {
    const { conversationId, selection } = turn;
    const seen: Anchor[] = [];
    if (selection) seen.push(selection);
    const pagesRead = new Set<string>();
    const denied = "该资料或版本不在本轮授权范围内、已撤权或已更新，无法访问。";
    function active() {
      signal.throwIfAborted();
      if (initial.disabled) return [];
      const live = library(conversationId);
      return initial.docs.filter(doc => live.some(other =>
        same(doc, other) && other.current === doc.current && other.stage !== "failed"));
    }
    function matching(resourceId?: string, revision?: string) {
      return active().filter(doc =>
        (!resourceId || doc.resourceId === resourceId) && (!revision || doc.revision === revision));
    }
    function single(resourceId?: string, revision?: string) {
      const docs = matching(resourceId, revision);
      if (!docs.length) return denied;
      if (!resourceId && !revision && selection) {
        const selected = docs.find(doc => same(doc, selection));
        if (selected) return selected;
      }
      if (docs.length === 1) return docs[0];
      return "当前范围有多篇或多个版本，请指定 resourceId 和 revision：" + JSON.stringify(
        docs.slice(0, 12).map(({resourceId, revision, title, pages}) => ({resourceId, revision, title, pages})));
    }
    function record(anchor: Anchor) {
      if ([...seen,...initialEvidence.map(e=>e.anchor)].some(previous => same(previous, anchor) && previous.page === anchor.page &&
        previous.quote === anchor.quote && JSON.stringify(previous.region) === JSON.stringify(anchor.region))) return false;
      seen.push(anchor);
      emitSource(anchor);
      return true;
    }
    function newEvidence(items: Evidence[]) {
      return items.filter(({anchor}) => record(anchor) && !pagesRead.has(
        JSON.stringify([anchor.resourceId, anchor.revision, anchor.page])));
    }
    function failure(error: unknown) {
      signal.throwIfAborted();
      if (error instanceof Error && error.name === "AbortError") throw error;
      return error instanceof Error ? error.message : "读取失败，请说明尚未查到的依据。";
    }
    return {
      available: () => active().length > 0,
      async readCard(resourceId, depth = "deep", revision) {
        const doc = single(resourceId, revision);
        if (typeof doc === "string") return doc;
        try {
          const { card } = await inspectCard(conversationId, doc, depth);
          if (!active().some(d => same(d, doc))) return denied;
          const fresh = newEvidence(card.evidence);
          return JSON.stringify({
            title: doc.title, resourceId: doc.resourceId, revision: doc.revision, pages: doc.pages,
            coverage: card.summary.split("\n")[0], limitations: card.limitations,
            correction: card.correction, alreadyProvided: card.evidence.length - fresh.length,
            evidence: fresh.map(({ anchor, kind, reason, metric, conditions }) => ({
              page: anchor.page, kind, role: reason, metric, conditions, quote: anchor.quote,
            })),
          });
        } catch (error) { return failure(error); }
      },
      async search(query, resourceId, revision) {
        const docs = matching(resourceId, revision);
        if (!docs.length) return denied;
        const sources = docs.map(({ resourceId, revision }) => ({resourceId, revision}));
        try {
          const found = await searchSources(conversationId, { query, sources }, !initial.explicit && !resourceId && !revision);
          const live = active();
          if (docs.some(doc => !live.some(d => same(d, doc)))) return denied;
          const fresh = newEvidence(found.evidence);
          const title = (ref: SourceRef) => docs.find(doc => same(doc, ref))?.title;
          return JSON.stringify({
            evidence: fresh.map(({ anchor, metric, conditions, kind }) => ({
              title: title(anchor), ...anchor, metric, conditions, kind,
            })),
            alreadyProvided: found.evidence.length - fresh.length,
            gaps: found.gaps.map(gap => ({...gap, title: title(gap)})), limitations: found.limitations,
          });
        } catch (error) { return failure(error); }
      },
      async readPage(page, resourceId, quote, revision) {
        const doc = single(resourceId, revision);
        if (typeof doc === "string") return doc;
        const ref = { resourceId: doc.resourceId, revision: doc.revision, page };
        const key = JSON.stringify([doc.resourceId, doc.revision, page]);
        try {
          const text = await workspace.readPage(doc.resourceId, doc.revision, page, conversationId);
          if (!active().some(d => same(d, doc))) return denied;
          const quoteWarning = quote && (!quote.trim() || !text.includes(quote))
            ? "所附 quote 未能在该页逐字匹配，未生成回跳锚点；如需标注请从 text 逐字复制。" : undefined;
          const cited = seen.some(a => same(a, ref) && a.page === page);
          let excerpt = quoteWarning ? undefined : quote;
          if (!excerpt && !cited) excerpt = text.trim().split("\n", 1)[0].slice(0, 160);
          if (excerpt) {
            const anchor = { ...ref, quote: excerpt };
            await workspace.verify(conversationId, anchor);
            if (!active().some(d => same(d, doc))) return denied;
            record(anchor);
          }
          const alreadyProvided = pagesRead.has(key);
          pagesRead.add(key);
          return JSON.stringify({
            title: doc.title, ...ref, pages: doc.pages, quoteWarning,
            ...(alreadyProvided ? { alreadyProvided: true } : { text }),
          });
        } catch (error) { return failure(error); }
      },
    };
  }

  return { api, searchTurn, authorizedScope, recentContext, inspectCard, sourceToolkit, close:()=>index.close(), async pick(id:string):Promise<SourceInfo|null> {
    store.conversation(id);
    const path = await options.pickFile();
    if (!path) return null;
    const canonical = await realpath(path);
    db.prepare("INSERT OR IGNORE INTO roots VALUES(?,?)").run(id,canonical);
    const doc = await bind(id,canonical,false);
    if (!doc || doc.stage==="failed") throw new Error(doc?.status ?? "读取失败");
    store.touch(id,doc.title);
    const {resourceId,revision,title,pages} = doc;
    return {resourceId,revision,title,pages};
  }};
}
