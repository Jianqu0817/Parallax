import { watch, type FSWatcher } from "node:fs";
import { extname } from "node:path";
import type { HistoryStore } from "./history.ts";
import type { openJobs } from "./workspaceJobs.ts";

// Watching a folder grants no sharing rights. The opt-in belongs to one conversation.
export function watchFolders(store:HistoryStore, jobs:ReturnType<typeof openJobs>,
  ownerOf:(id:string)=>string, verify:(id:string,root:string)=>Promise<void>, changed:(id:string)=>void) {
  const db=store.db;
  db.exec("CREATE TABLE IF NOT EXISTS folder_sync(conversation TEXT PRIMARY KEY,owner TEXT,root TEXT)");
  type Subscription = { owner:string; watcher?:FSWatcher; timer?:NodeJS.Timeout };
  const subscriptions=new Map<string,Subscription>();
  const errors=new Map<string,string>();
  let closed=false;
  function disconnect(id:string) {
    const entry=subscriptions.get(id);
    entry?.watcher?.close();
    clearTimeout(entry?.timer);
    subscriptions.delete(id);
  }
  function disable(id:string) {
    disconnect(id);
    errors.delete(id);
    db.prepare("DELETE FROM folder_sync WHERE conversation=?").run(id);
  }
  function disableOwner(owner:string) {
    for (const [id,entry] of subscriptions) if (entry.owner===owner) disable(id);
  }
  async function enable(id:string,owner:string,root:string) {
    disconnect(id);
    errors.delete(id);
    const entry:Subscription={owner};
    subscriptions.set(id,entry);
    const stale=()=>closed || subscriptions.get(id)!==entry;
    function failed() {
      if (stale()) return;
      disable(id);
      errors.set(id,"自动同步已关闭。请确认目录可访问且有写入权限，再重新启用。");
      changed(id);
    }
    function schedule() {
      if (stale()) return;
      clearTimeout(entry.timer);
      entry.timer=setTimeout(()=>{
        if (stale()) return;
        try {
          if (ownerOf(id)!==owner || store.conversation(id)==="read") return failed();
          if (jobs.running(task=>task.owner===owner && task.job.kind==="sync")) return schedule();
          jobs.start(id,"自动同步工作区",{kind:"sync",root,grant:"conversation",automatic:true});
        } catch { failed(); }
      },900);
      entry.timer.unref();
    }
    try {
      await verify(id,root);
      if (stale()) return;
      if (store.conversation(id)==="read" || ownerOf(id)!==owner) return failed();
      entry.watcher=watch(root,{recursive:true,persistent:false},(event,name)=>{
        if (name && /(^|[\\/])(\.[^\\/]+|node_modules)([\\/]|$)/.test(name)) return;
        if (!name || /\.(md|txt|pdf)$/i.test(name) || (event==="rename" && !extname(name))) schedule();
      });
      entry.watcher.on("error",failed);
      db.prepare("INSERT OR REPLACE INTO folder_sync VALUES(?,?,?)").run(id,owner,root);
      schedule();
    } catch { failed(); }
  }
  const ready=Promise.all(db.prepare("SELECT * FROM folder_sync").all()
    .map(row=>enable(String(row.conversation),String(row.owner),String(row.root))));
  return {
    enable,disable,disableOwner,enabled:(id:string)=>subscriptions.has(id),issue:(id:string)=>errors.get(id),
    async close(){
      closed=true;
      for (const id of subscriptions.keys()) disconnect(id);
      await ready;
    },
  };
}
