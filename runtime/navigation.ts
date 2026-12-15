import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Scope, SourceInfo } from "../contracts/v0.ts";
import type { ConversationEdit, ConversationItem, Space, SpaceEdit } from "../contracts/rc2.ts";

// Navigation changes the location of a conversation, never its identity or its original turns.
export class NavigationStore {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY, scope TEXT NOT NULL, access TEXT NOT NULL DEFAULT 'autonomous',
        deleted INTEGER NOT NULL DEFAULT 0, moved INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS memory_ranges(conversation TEXT PRIMARY KEY, settings TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS spaces (
        kind TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,parentId TEXT,archived INTEGER NOT NULL DEFAULT 0,
        library TEXT UNIQUE, deleted INTEGER NOT NULL DEFAULT 0, domains TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY(kind,id)
      );
      INSERT OR IGNORE INTO spaces(kind,id,name)
        SELECT scope->>'kind',scope->>'id',scope->>'id' FROM conversations WHERE scope->>'kind'!='free';
    `);
    // A single legacy parent becomes a domain link only if it identified a domain.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('spaces') WHERE name='domains'").get()) {
      db.exec(`
        BEGIN IMMEDIATE;
        ALTER TABLE spaces ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE spaces ADD COLUMN domains TEXT NOT NULL DEFAULT '[]';
        UPDATE spaces SET domains=json_array(parentId) WHERE kind IN ('project','course')
          AND parentId IN (SELECT id FROM spaces WHERE kind='domain');
        COMMIT;
      `);
    }
    // Older workbenches could have conversations before a spaces table existed.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('conversations') WHERE name='moved'").get()) {
      db.exec(`
        BEGIN IMMEDIATE;
        ALTER TABLE conversations ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE conversations ADD COLUMN moved INTEGER NOT NULL DEFAULT 0;
        COMMIT;
      `);
    }
    db.exec(`
      CREATE VIEW IF NOT EXISTS active_conversations AS
        SELECT c.* FROM conversations c LEFT JOIN spaces s
          ON s.kind=c.scope->>'kind' AND s.id=c.scope->>'id'
        WHERE c.deleted=0 AND coalesce(s.deleted,0)=0;
      CREATE VIEW IF NOT EXISTS domain_links AS
        SELECT s.kind, s.id, d.id AS domainId, d.library, d.archived, link.key AS position
        FROM spaces s JOIN json_each(s.domains) link
        JOIN spaces d ON d.kind='domain' AND d.id=link.value AND d.deleted=0;
      CREATE VIEW IF NOT EXISTS accessible_domains AS
        SELECT c.id AS conversation,l.domainId,l.library,l.position
        FROM active_conversations c JOIN domain_links l
          ON l.kind=c.scope->>'kind' AND l.id=c.scope->>'id'
        LEFT JOIN memory_ranges r ON r.conversation=c.id
        WHERE l.archived=0 AND coalesce(r.settings->>'mode','current')!='isolated';
    `);
  }

  listSpaces(): Space[] {
    return this.db.prepare(`
      SELECT s.kind,s.id,s.name,s.archived,s.deleted,s.parentId,s.domains,
        (SELECT json_group_array(domainId ORDER BY position) FROM domain_links l
          WHERE l.kind=s.kind AND l.id=s.id) AS visible
      FROM spaces s ORDER BY s.rowid
    `).all().map(row => {
      const domainIds: string[] = JSON.parse(String(row.visible));
      const parentId = row.domains === "[]" ? row.parentId : domainIds[0];
      return {
        kind:row.kind as Space["kind"], id:String(row.id), name:String(row.name), archived:!!row.archived,
        ...(row.deleted ? {deleted:true} : {}),
        ...(parentId ? {parentId:String(parentId)} : {}),
        ...(row.kind === "domain" ? {} : {domainIds}),
      };
    });
  }

  changeSpace(edit: SpaceEdit): Space {
    const id = edit.type === "create" ? randomUUID() : edit.id;
    const spaces = this.listSpaces();
    const matches = spaces.filter(space => space.id === id);
    if (edit.type !== "create" && matches.length !== 1) throw Error("没有唯一匹配的空间。");
    const current = matches[0];
    if (current?.deleted && edit.type !== "recover") throw Error("请先从回收站恢复这个空间。");

    if (edit.type === "create" || edit.type === "domains") {
      const kind = edit.type === "create" ? edit.kind : current.kind;
      if (!["domain","project","course"].includes(kind)) throw Error("无法创建这种空间。");
      const parent = edit.type === "create" && edit.parentId
        ? spaces.find(space => space.id === edit.parentId && !space.archived && !space.deleted) : undefined;
      if (edit.type === "create" && edit.parentId && !parent) throw Error("请先恢复上级空间。");
      const inherited = parent?.kind === "domain" && kind !== "domain" ? [parent.id] : [];
      const domains = [...new Set(edit.domainIds ?? inherited)];
      const parentId = edit.domainIds === undefined ? parent?.id : domains[0];
      if (kind === "domain" && (domains.length || edit.type === "domains")) throw Error("领域不能挂到其他领域下。");
      for (const domainId of domains) {
        const domain = spaces.find(space => space.kind === "domain" && space.id === domainId);
        if (!domain || domain.deleted || (domain.archived && !current?.domainIds?.includes(domainId))) {
          throw Error("目标领域不存在，或需要先恢复。");
        }
      }
      if (edit.type === "create") {
        const name = edit.name.trim();
        if (!name) throw Error("请填写空间名称。");
        this.db.prepare("INSERT INTO spaces(kind,id,name,parentId,domains) VALUES(?,?,?,?,?)")
          .run(kind,id,name,parentId ?? null,JSON.stringify(domains));
      } else {
        this.db.prepare("UPDATE spaces SET parentId=?,domains=? WHERE id=?")
          .run(domains[0] ?? null,JSON.stringify(domains),id);
      }
    } else if (edit.type === "rename") {
      const name = edit.name.trim();
      if (!name) throw Error("请填写空间名称。");
      this.db.prepare("UPDATE spaces SET name=? WHERE id=?").run(name,id);
    } else if (edit.type === "trash" || edit.type === "recover") {
      this.db.prepare("UPDATE spaces SET deleted=? WHERE id=?").run(edit.type === "trash" ? 1 : 0,id);
    } else if (edit.type === "archive" || edit.type === "restore") {
      this.db.prepare("UPDATE spaces SET archived=? WHERE id=?").run(edit.type === "archive" ? 1 : 0,id);
    } else throw Error("无法识别空间操作。");
    return this.listSpaces().find(space => space.id === id)!;
  }

  isTrashed(id: string): boolean {
    return !!this.db.prepare(`
      SELECT 1 FROM conversations c WHERE id=? AND NOT EXISTS (SELECT 1 FROM active_conversations WHERE id=c.id)
    `).get(id);
  }

  scope(id: string): Scope {
    const row = this.db.prepare("SELECT scope FROM active_conversations WHERE id=?").get(id);
    if (!row) throw Error("找不到这段对话，或已移入回收站。");
    return JSON.parse(String(row.scope));
  }

  changeConversation(edit: ConversationEdit): void {
    const id = edit.conversationId;
    if (edit.type === "recover" || edit.type === "trash") {
      const result = this.db.prepare("UPDATE conversations SET deleted=? WHERE id=?")
        .run(edit.type === "trash" ? 1 : 0,id);
      if (!result.changes) throw Error("找不到这段对话。");
      return;
    }
    if (edit.type !== "move") throw Error("无法识别对话操作。");
    const from = this.scope(id);
    const target = edit.scope;
    if (target.kind !== "free") {
      const available = this.db.prepare("SELECT 1 FROM spaces WHERE kind=? AND id=? AND archived=0 AND deleted=0")
        .get(target.kind,target.id);
      if (!available) throw Error("目标空间不存在，或需要先恢复。");
    }
    if (from.kind === target.kind && (from.kind === "free" || (target.kind !== "free" && from.id === target.id))) return;
    const scope = target.kind === "free" ? {kind:"free"} : {kind:target.kind,id:target.id};
    this.db.prepare("UPDATE conversations SET scope=?,moved=1 WHERE id=?").run(JSON.stringify(scope),id);
  }

  projectLibrary(id: string, create = false): string | undefined {
    const scope = this.scope(id);
    if (scope.kind !== "project" && scope.kind !== "domain") return undefined;
    if (create) this.db.prepare("UPDATE spaces SET library=? WHERE kind=? AND id=? AND library IS NULL")
      .run(randomUUID(),scope.kind,scope.id);
    const key = this.db.prepare("SELECT library FROM spaces WHERE kind=? AND id=?").get(scope.kind,scope.id)?.library;
    return key ? String(key) : undefined;
  }

  private linkedDomains(id: string) {
    return this.db.prepare(`
      SELECT domainId,library FROM accessible_domains WHERE conversation=? ORDER BY position
    `).all(id);
  }

  domainIds(id: string): string[] {
    return this.linkedDomains(id).map(row => String(row.domainId));
  }

  domainLibraries(id: string): string[] {
    return this.linkedDomains(id).filter(row => row.library).map(row => String(row.library));
  }

  listConversations(): ConversationItem[] {
    // The sidebar receives locators only. Never expose paths, reader state or document text.
    const documents = new Map<string,Map<string,SourceInfo>>();
    const addDocument = (owner: string, source: SourceInfo) => {
      const {resourceId,revision,title,pages} = source;
      const docs = documents.get(owner) ?? new Map<string,SourceInfo>();
      if (!docs.has(resourceId)) docs.set(resourceId,{resourceId,revision,title,pages});
      documents.set(owner,docs);
    };
    if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='editions'").get()) {
      for (const row of this.db.prepare(`
        SELECT conversation,info FROM editions WHERE current=1 AND info->>'stage'!='failed'
          AND resource NOT IN (SELECT resource FROM revoked_sources) ORDER BY rowid DESC
      `).iterate()) addDocument(String(row.conversation),JSON.parse(String(row.info)));
    }
    for (const row of this.db.prepare(`
      SELECT conversation,metadata FROM sources WHERE id NOT IN (SELECT resource FROM revoked_sources)
    `).iterate()) addDocument(String(row.conversation),JSON.parse(String(row.metadata)));

    const rows = this.db.prepare(`
      SELECT c.id,c.scope,c.deleted,s.library,coalesce(t.input->>'text',a.title,'新对话') AS preview,
        max(coalesce(t.created,''),coalesce(a.updated,'')) AS updated,
        s.deleted AS spaceDeleted, w.body->'localNotes' AS notes,
        (SELECT json_group_array(library ORDER BY position) FROM accessible_domains
         WHERE conversation=c.id AND library IS NOT NULL) AS libraries
      FROM conversations c LEFT JOIN spaces s ON s.kind=c.scope->>'kind' AND s.id=c.scope->>'id'
      LEFT JOIN workspace_state w ON w.conversation=c.id LEFT JOIN activity a ON a.id=c.id
      LEFT JOIN turns t ON t.rowid=(SELECT max(rowid) FROM turns WHERE conversation=c.id)
      ORDER BY updated DESC,a.rowid DESC,t.rowid DESC,c.rowid DESC
    `).all();
    return rows.map(row => {
      const conversationId = String(row.id);
      const inTrash = row.deleted || row.spaceDeleted;
      const notes: ConversationItem["notes"] = inTrash ? [] : JSON.parse(String(row.notes ?? "[]"));
      const owners = [conversationId];
      if (row.library) owners.push(String(row.library));
      owners.push(...JSON.parse(String(row.libraries)));
      return {
        conversationId, scope:JSON.parse(String(row.scope)), preview:String(row.preview).replace(/\s+/g," ").slice(0,72),
        ...(row.deleted ? {deleted:true} : {}),
        notes:notes.map(({id,text}) => ({id,text})),
        documents:inTrash ? [] : owners.flatMap(owner => Array.from(documents.get(owner)?.values() ?? [])),
      };
    });
  }
}
