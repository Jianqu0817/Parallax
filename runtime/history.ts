import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { Access, Scope, SourceInfo, Turn, TurnEvent, WorkbenchHost } from "../contracts/v0.ts";
import type { Space, SpaceEdit, WorkspaceState } from "../contracts/rc2.ts";
import { allowed, refKey, uniqueRefs, type AccessView } from "./contextHistory.ts";
import type { SourceRef } from "../contracts/v02.ts";
import type { TeacherHint } from "../contracts/v03.ts";

type History = Awaited<ReturnType<WorkbenchHost["open"]>>["history"];

// The UI ledger is not a second prompt history. Pi alone reconstructs model context.
export class HistoryStore {
  readonly db: DatabaseSync;

  constructor(dataDir: string) {
    this.db = new DatabaseSync(join(dataDir, "workbench.sqlite"));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY, scope TEXT NOT NULL, access TEXT NOT NULL DEFAULT 'autonomous'
      );
      CREATE TABLE IF NOT EXISTS activity (
        id TEXT PRIMARY KEY REFERENCES conversations(id), title TEXT NOT NULL, updated TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS spaces (
        kind TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,parentId TEXT,archived INTEGER NOT NULL DEFAULT 0,
        library TEXT UNIQUE,PRIMARY KEY(kind,id)
      );
      INSERT OR IGNORE INTO spaces(kind,id,name)
        SELECT scope->>'kind',scope->>'id',scope->>'id' FROM conversations WHERE scope->>'kind'!='free';
      CREATE TABLE IF NOT EXISTS workspace_state(
        conversation TEXT PRIMARY KEY REFERENCES conversations(id), body TEXT NOT NULL, updated TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS revoked_sources(resource TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS sources (
        id TEXT PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id), metadata TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS turns (
        id TEXT PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id),
        input TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS by_conversation ON turns(conversation);
      CREATE TABLE IF NOT EXISTS context_turns (
        turn TEXT PRIMARY KEY REFERENCES turns(id), entry TEXT NOT NULL,
        refs TEXT NOT NULL, memory_ids TEXT NOT NULL, temporary INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS discussions (
        conversation TEXT PRIMARY KEY REFERENCES conversations(id),
        correction TEXT NOT NULL DEFAULT '', stats TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS events (
        turn TEXT NOT NULL REFERENCES turns(id), seq INTEGER NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(turn, seq)
      );
    `);
    this.upgradeContextLinks();
    // At process startup an unfinished turn has no live producer. Never resubmit it.
    const pending = this.db.prepare(`
      SELECT t.id, coalesce(max(e.seq), 0) AS last FROM turns t LEFT JOIN events e ON t.id=e.turn
      GROUP BY t.id HAVING count(*) FILTER (WHERE json_extract(e.body, '$.type')='end')=0
    `).all();
    for (const row of pending) {
      this.record({ turnId: String(row.id), seq: Number(row.last) + 1, type: "end",
        status: "cancelled", reason: "上次运行中断，已保留进度，没有重新执行。" });
    }
  }

  // RC.3/4 stored the immediate sources, but not the history that a teacher
  // could paraphrase. Replay only the provenance ledger, never the text.
  private upgradeContextLinks() {
    const db = this.db;
    if (Number(db.prepare("PRAGMA user_version").get()?.user_version) >= 1) return;
    db.exec("BEGIN IMMEDIATE");
    try {
      const update = db.prepare("UPDATE context_turns SET refs=?, memory_ids=? WHERE turn=?");
      const rows = db.prepare(`SELECT t.conversation,t.id,t.input,c.refs,c.memory_ids
        FROM turns t LEFT JOIN context_turns c ON c.turn=t.id ORDER BY t.conversation,t.rowid`);
      const citations = db.prepare("SELECT body->'anchor' AS anchor FROM events WHERE turn=? AND body->>'type'='source'");
      let conversation = "";
      const sources = new Map<string,SourceRef>();
      const memories = new Set<string>();
      for (const row of rows.iterate()) {
        if (conversation !== row.conversation) {
          conversation = String(row.conversation);
          sources.clear();
          memories.clear();
        }
        const turn: Turn = JSON.parse(String(row.input));
        const direct: SourceRef[] = row.refs ? JSON.parse(String(row.refs)) : [];
        if (turn.selection) direct.push(turn.selection);
        for (const item of citations.all(row.id)) direct.push(JSON.parse(String(item.anchor)));
        const limit = turn.sources ?? (turn.selection ? [turn.selection] : undefined);
        const inherited = limit ? limit.filter(ref=>sources.has(refKey(ref))) : [...sources.values()];
        const refs = uniqueRefs([...direct,...inherited]);
        const ids: string[] = row.memory_ids ? JSON.parse(String(row.memory_ids)) : [];
        for (const ref of refs) sources.set(refKey(ref),ref);
        for (const id of ids) memories.add(id);
        if (row.refs && (inherited.length || memories.size > ids.length || direct.length)) {
          update.run(JSON.stringify(refs),JSON.stringify([...memories]),row.id);
        }
      }
      db.exec("PRAGMA user_version=1; COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  listSpaces(): Space[] {
    return this.db.prepare("SELECT kind,id,name,parentId,archived FROM spaces ORDER BY rowid").all().map(row=>({
      kind:row.kind as Space["kind"], id:String(row.id), name:String(row.name),archived:!!row.archived,
      ...(row.parentId?{parentId:String(row.parentId)}:{}),
    }));
  }

  changeSpace(edit:SpaceEdit) {
    const id = edit.type==="create" ? randomUUID() : edit.id;
    const spaces = this.listSpaces();
    if (edit.type!=="create" && spaces.filter(s=>s.id===id).length!==1) throw Error("没有唯一匹配的空间。");
    if (edit.type==="create" || edit.type==="rename") {
      const name=edit.name.trim();
      if(!name) throw Error("请填写空间名称。");
      if(edit.type==="create") {
        if(!["domain","project","course"].includes(edit.kind)) throw Error("无法创建这种空间。");
        if(edit.parentId && !spaces.some(s=>s.id===edit.parentId && !s.archived)) throw Error("请先恢复上级空间。");
        this.db.prepare("INSERT INTO spaces(kind,id,name,parentId) VALUES(?,?,?,?)").run(edit.kind,id,name,edit.parentId??null);
      } else this.db.prepare("UPDATE spaces SET name=? WHERE id=?").run(name,id);
    } else this.db.prepare("UPDATE spaces SET archived=? WHERE id=?").run(edit.type==="archive"?1:0,id);
    return this.listSpaces().find(s=>s.id===id)!;
  }

  scope(id:string):Scope {
    const row=this.db.prepare("SELECT scope FROM conversations WHERE id=?").get(id);
    if(!row) throw Error("找不到这段对话。");
    return JSON.parse(String(row.scope));
  }

  projectLibrary(id:string,create=false):string|undefined {
    const scope=this.scope(id);
    if(scope.kind!=="project") return undefined;
    if(create) this.db.prepare("UPDATE spaces SET library=? WHERE kind='project' AND id=? AND library IS NULL")
      .run(randomUUID(),scope.id);
    const key=this.db.prepare("SELECT library FROM spaces WHERE kind='project' AND id=?").get(scope.id)?.library;
    return key ? String(key) : undefined;
  }

  loadWorkspace(id:string):WorkspaceState {
    this.conversation(id);
    const row=this.db.prepare("SELECT body FROM workspace_state WHERE conversation=?").get(id);
    return row ? JSON.parse(String(row.body)) : {};
  }

  saveWorkspace(id:string,patch:WorkspaceState) {
    const before=this.loadWorkspace(id);
    const state={...before,...patch};
    const savedAt=new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT OR REPLACE INTO workspace_state VALUES (?,?,?)").run(id,JSON.stringify(state),savedAt);
      this.touch(id,state.source?.title || state.draftText?.slice(0,40) || "手稿与辨析");
      this.db.exec("COMMIT");
    } catch(error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return {savedAt};
  }

  conversation(id: string, scope?: Scope): Access {
    const row = this.db.prepare("SELECT scope, access FROM conversations WHERE id=?").get(id);
    if (!row) throw new Error("找不到这段对话。");
    const saved: Scope = JSON.parse(String(row.scope));
    if (scope && (saved.kind !== scope.kind ||
      (saved.kind !== "free" && scope.kind !== "free" && saved.id !== scope.id))) {
      throw new Error("对话不属于当前范围。");
    }
    if (row.access === "read" || row.access === "autonomous" || row.access === "full") return row.access;
    throw new Error("权限记录无效。");
  }

  open(scope: Scope, id?: string) {
    const conversationId = id ?? randomUUID();
    if(scope.kind!=="free"){
      const space=this.db.prepare("SELECT archived FROM spaces WHERE kind=? AND id=?").get(scope.kind,scope.id);
      if(space?.archived) throw Error("空间已归档，请先恢复。");
      if(!space && !id) this.db.prepare("INSERT INTO spaces(kind,id,name) VALUES(?,?,?)").run(scope.kind,scope.id,scope.id);
    }
    if (id === undefined) {
      this.db.prepare("INSERT INTO conversations(id,scope) VALUES(?,?)").run(conversationId, JSON.stringify(scope));
    }
    const access = this.conversation(conversationId, scope);
    const history: History = [];
    const rows = this.db.prepare("SELECT id,input FROM turns WHERE conversation=? ORDER BY rowid");
    const events = this.db.prepare("SELECT body FROM events WHERE turn=? ORDER BY seq");
    for (const row of rows.all(conversationId)) {
      history.push({
        turn: JSON.parse(String(row.input)),
        events: events.all(row.id).map(item => JSON.parse(String(item.body))),
      });
    }
    return { conversationId, access, history };
  }

  recent() {
    // A saved short lesson, document or research delegation can precede the first chat.
    const rows = this.db.prepare(`
      SELECT c.id, c.scope, max(coalesce(t.created,''),coalesce(a.updated,'')) AS created,
        coalesce(json_extract(t.input, '$.text'),a.title) AS preview,s.name
      FROM conversations c LEFT JOIN spaces s ON s.kind=c.scope->>'kind' AND s.id=c.scope->>'id'
      LEFT JOIN activity a ON a.id=c.id LEFT JOIN turns t ON t.rowid=(
        SELECT max(rowid) FROM turns WHERE conversation=c.id
      ) WHERE (a.id IS NOT NULL OR t.id IS NOT NULL) AND coalesce(s.archived,0)=0
      ORDER BY created DESC,a.rowid DESC,t.rowid DESC
    `).all();
    return rows.map(row => {
      const scope: Scope = JSON.parse(String(row.scope));
      const preview = String(row.preview).replace(/\s+/g, " ").slice(0, 72);
      return {
        conversationId: String(row.id), scope, preview,
        title: scope.kind === "free" ? preview.slice(0, 18) : String(row.name??scope.id),
        updatedAt: new Date(String(row.created) + "Z").toLocaleDateString("zh-CN"),
      };
    });
  }

  touch(id: string, title: string) {
    this.db.prepare("INSERT OR REPLACE INTO activity VALUES(?,?,CURRENT_TIMESTAMP)").run(id,title);
  }

  listSources(conversationId: string): SourceInfo[] {
    this.conversation(conversationId);
    return this.db.prepare("SELECT metadata FROM sources WHERE conversation=? ORDER BY rowid DESC")
      .all(conversationId).map(row => JSON.parse(String(row.metadata)));
  }

  answer(conversationId: string, turnId: string): Turn {
    const row = this.db.prepare("SELECT input FROM turns WHERE conversation=? AND id=?").get(conversationId, turnId);
    if (!row) throw new Error("当前对话中找不到这条作答。");
    return JSON.parse(String(row.input));
  }

  teacherHints(answer:Turn,task?:string,view?:AccessView):TeacherHint[] {
    const previous=this.db.prepare(`SELECT t.id,t.input,c.refs,c.memory_ids FROM turns t
      LEFT JOIN context_turns c ON c.turn=t.id WHERE t.conversation=?
      AND t.rowid < (SELECT rowid FROM turns WHERE id=?) ORDER BY t.rowid DESC LIMIT 6`)
      .all(answer.conversationId,answer.turnId);
    const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\s，。！？；、：]/gu,"");
    const related=(a:string,b:string)=>{
      const x=normalize(a), y=normalize(b);
      const width=Math.min(6,x.length,y.length);
      if(width<3) return false;
      for(let i=0;i<=x.length-width;i++) if(y.includes(x.slice(i,i+width))) return true;
      return false;
    };
    const read=this.db.prepare("SELECT body FROM events WHERE turn=? ORDER BY seq");
    const revoked=this.db.prepare("SELECT 1 FROM revoked_sources WHERE resource=?");
    const references=(turn:Turn)=>turn.selection ? [turn.selection,...turn.sources??[]] : turn.sources??[];
    const targets=references(answer);
    const hints:TeacherHint[]=[];
    let remaining=3000;
    for(const row of previous){
      const parent:Turn=JSON.parse(String(row.input));
      const sources=references(parent);
      if(view && !allowed({
        refs:[...sources,...JSON.parse(String(row.refs ?? "[]"))],
        memoryIds:JSON.parse(String(row.memory_ids ?? "[]")),
      },view)) continue;
      if(sources.some(ref=>revoked.get(ref.resourceId))) continue;
      if(targets.length && sources.length && !sources.some(ref=>targets.some(target=>
        ref.resourceId===target.resourceId && ref.revision===target.revision))) continue;
      const board=new Map<string,string>();
      let spoken="";
      let withdrawn=false;
      for(const eventRow of read.all(row.id)){
        const event:TurnEvent=JSON.parse(String(eventRow.body));
        if(event.type==="source" && (revoked.get(event.anchor.resourceId) || (view && !view.allows(event.anchor)))) withdrawn=true;
        if(event.type==="delta") spoken+=event.text;
        if(event.type==="board") board.set(event.blockId,event.markdown);
      }
      if(withdrawn) continue;
      // Exact task/selection identity is stronger than literal word overlap.
      const sameTask=!!task?.trim() && normalize(parent.text)===normalize(task);
      const sameExcerpt=answer.selection && parent.selection && answer.selection.resourceId===parent.selection.resourceId &&
        answer.selection.revision===parent.selection.revision && answer.selection.page===parent.selection.page &&
        !!answer.selection.quote && answer.selection.quote===parent.selection.quote;
      for(const [kind,body] of [["answer",spoken],["board",[...board.values()].join("\n")]] as const){
        const lines=body.split(/(?<=[。！？])|\n/u).filter(line=>line.trim());
        // A worked step on the immediately preceding board can be used
        // without repeating its wording. The evaluator decides its relevance.
        const precedingBoard = row === previous[0] && kind === "board" && !task?.trim();
        const relevant = sameTask || sameExcerpt || precedingBoard ? body :
          lines.filter(line=>related(line,answer.text) || related(line,task??"")).join("\n");
        const text = relevant.slice(0,Math.min(1500,remaining));
        if(text) hints.push({kind,turnId:parent.turnId,text});
        remaining-=text.length;
      }
      if(!remaining) break;
    }
    return hints;
  }

  setAccess(id: string, requested: Access) {
    this.conversation(id);
    if (!["read", "autonomous", "full"].includes(requested)) throw new Error("未知的权限选项。");
    this.db.prepare("UPDATE conversations SET access=? WHERE id=?").run(requested, id);
    return requested;
  }

  begin(turn: Turn) {
    this.conversation(turn.conversationId, turn.scope);
    if (!turn.turnId || !turn.text.trim() || !["ask", "compare", "delegate"].includes(turn.action)) {
      throw new Error("请通过提问、辨析或委托发送内容。");
    }
    const result = this.db.prepare("INSERT INTO turns(id,conversation,input) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING")
      .run(turn.turnId, turn.conversationId, JSON.stringify(turn));
    if (result.changes) return true;
    const previous = this.db.prepare("SELECT input FROM turns WHERE id=?").get(turn.turnId);
    if (previous?.input !== JSON.stringify(turn)) throw new Error("该回合编号已经用于其他内容。");
    return false;
  }

  record(event: TurnEvent) {
    this.db.prepare("INSERT INTO events(turn,seq,body) VALUES(?,?,?)")
      .run(event.turnId, event.seq, JSON.stringify(event));
  }
}
