import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type { AgentChange, AgentWorkspace } from "../contracts/agent.ts";
import type { HistoryStore } from "./history.ts";
import type { HostOptions } from "./index.ts";
import type { openLibrary } from "./library.ts";
import { openTurnFiles } from "../services/turnFiles/index.ts";
import { openJournal } from "../services/fileJournal/index.ts";
import { projectResources, type ProjectResources } from "./executionTools.ts";
import { watchFolders } from "./folderSync.ts";
import { openJobs } from "./workspaceJobs.ts";

interface Binding { root:string; trusted:boolean; identity:string; token:string }
const empty:ProjectResources = {instruction:"",skills:[]};

export function openAgentWorkspace(options:HostOptions, store:HistoryStore, library:ReturnType<typeof openLibrary>,
  interrupt:(same:(id:string)=>boolean)=>Promise<void>) {
  const {dataDir}=options;
  const {db}=store;
  db.exec("CREATE TABLE IF NOT EXISTS agent_roots(owner TEXT PRIMARY KEY, body TEXT NOT NULL)");
  const ownerOf=(id:string)=>{
    const scope=store.scope(id);
    return scope.kind==="free" ? "free:"+id : scope.kind+":"+scope.id;
  };
  function binding(id:string): Binding|undefined {
    const row=db.prepare("SELECT body FROM agent_roots WHERE owner=?").get(ownerOf(id));
    return row && JSON.parse(String(row.body));
  }
  async function identity(root:string,signal:AbortSignal) {
    if (!isAbsolute(root)) throw Error("请选择绝对目录。");
    await openTurnFiles("",signal,{workspace:root,protectedRoots:[dataDir]});
    const s=await stat(root,{bigint:true});
    return s.dev+":"+s.ino;
  }
  async function verifyRoot(id:string,root:string,signal=new AbortController().signal) {
    const current=binding(id);
    if (!current || current.root!==root || current.identity!==await identity(root,signal) ||
        binding(id)?.token!==current.token) throw Error("工作区已变更，请重新绑定目录。");
  }
  const updates=new Map<string,NodeJS.Timeout>();
  function changed(id:string) {
    if (!options.onAgentChange || updates.has(id)) return;
    updates.set(id,setTimeout(()=>{
      updates.delete(id);
      options.onAgentChange?.(id);
    },150));
  }
  const jobs=openJobs(store,library,dataDir,ownerOf,verifyRoot,options.notify,changed);
  const folders=watchFolders(store,jobs,ownerOf,verifyRoot,changed);
  const changing = new Set<string>();

  async function project(id:string,signal:AbortSignal) {
    const current=binding(id);
    if (!current) return { root:undefined, resources:empty };
    try {
      await verifyRoot(id,current.root,signal);
      const resources=current.trusted ? await projectResources(current.root,signal) : empty;
      if (binding(id)?.token!==current.token) throw Error("目录授权已变更。");
      return { root:current.root, resources };
    } catch (error) {
      signal.throwIfAborted();
      return { root:undefined, resources:{ ...empty, issue:error instanceof Error?error.message:"工作区不可用。" } };
    }
  }
  async function snapshot(id:string):Promise<AgentWorkspace> {
    const current=binding(id);
    const {root,resources}=await project(id,new AbortController().signal);
    const history=root ? await openJournal(dataDir,root).history() : [];
    const items=await jobs.list(id);
    if (binding(id)?.token!==current?.token) throw Error("设置已变更，请重新打开工作区。");
    return {root:current?.root,trusted:!!current?.trusted,autoSync:folders.enabled(id),history,jobs:items,issue:resources.issue ?? folders.issue(id),
      hasInstructions:!!resources.instruction,skills:resources.skills.map(({name,description})=>({name,description}))};
  }
  // A chat request can establish a fresh binding only after confirmation. Replacing an
  // existing root would revoke the caller itself, so that stays in the settings panel.
  async function bindFromChat(id:string, root:string, signal:AbortSignal) {
    const owner=ownerOf(id);
    const fingerprint=await identity(root,signal);
    signal.throwIfAborted();
    if (changing.has(owner) || ownerOf(id)!==owner || binding(id) || store.conversation(id)==="read") {
      throw Error("绑定范围或权限已改变，请在设置中核对。");
    }
    const next:Binding={root,trusted:false,identity:fingerprint, token:randomUUID()};
    db.prepare("INSERT INTO agent_roots VALUES (?,?)").run(owner,JSON.stringify(next));
    changed(id);
  }

  async function change(id:string, action:AgentChange):Promise<AgentWorkspace> {
    const owner=ownerOf(id);
    if (changing.has(owner)) throw Error("正在更新工作区，请稍候。");
    const check=()=>{
      if (ownerOf(id)!==owner) throw Error("当前空间已经改变。");
      if (store.conversation(id)==="read" && action.type!=="unbind" && action.type!=="pause" &&
          !((action.type==="trust" || action.type==="autoSync") && !action.enabled)) throw Error("当前仅阅读，请先切换权限。");
    };
    check();
    const current=binding(id);
    changing.add(owner);
    try {
      if (action.type==="autoSync") {
        if (!current) throw Error("请先绑定工作区。");
        if (action.enabled===true) await folders.enable(id,owner,current.root);
        else {
          folders.disable(id);
          await jobs.pauseWhere(task=>task.conversation===id && task.assignment.kind==="sync" && !!task.assignment.automatic);
        }
      } else if (action.type==="pause" || action.type==="resume") {
        const {assignment}=jobs.get(id,action.id);
        if (action.type==="pause" && assignment.kind==="sync" && assignment.automatic) folders.disable(id);
        await jobs.control(id,action.id,action.type);
      } else if (action.type==="sync" || action.type==="undo") {
        if (!current) throw Error("请先绑定工作区。");
        await verifyRoot(id,current.root);
        check();
        if (action.type==="sync") {
          if (action.grant!=="conversation" && action.grant!==store.scope(id).kind) throw Error("请指定当前空间。");
          jobs.start(id,"同步工作区资料",{kind:"sync",root:current.root,grant:action.grant});
        } else {
          await openJournal(dataDir,current.root,undefined,check).undo(action.id);
        }
      } else {
        let next:Binding|undefined;
        if (action.type==="bind") {
          if (!options.pickWorkspace) throw Error("当前宿主没有目录选择器。");
          const path=await options.pickWorkspace();
          if (!path) return snapshot(id);
          const root=resolve(path);
          next={root,identity:await identity(root,new AbortController().signal),token:randomUUID(),trusted:false};
        } else if (action.type==="trust" && current) {
          await verifyRoot(id,current.root);
          next={...current,token:randomUUID(),trusted:action.enabled===true};
        } else if (action.type!=="unbind") throw Error("请先选择工作目录。");
        check();
        if (current) {
          if (action.type!=="trust") folders.disableOwner(owner);
          await interrupt(other=>ownerOf(other)===owner);
          await jobs.pauseWhere(task=>task.owner===owner && task.job.kind==="sync");
        }
        check();
        if (next) db.prepare("INSERT OR REPLACE INTO agent_roots VALUES (?,?)").run(owner,JSON.stringify(next));
        else db.prepare("DELETE FROM agent_roots WHERE owner=?").run(owner);
      }
      return await snapshot(id);
    } finally {
      changing.delete(owner);
    }
  }
  return { snapshot,change,jobs,project,ownerOf,binding,bindFromChat,folders,verifyRoot,changing:(id:string)=>changing.has(ownerOf(id)),
    async close() {
      await folders.close();
      await jobs.pauseWhere(()=>true);
      for (const timer of updates.values()) clearTimeout(timer);
    },
  };
}
