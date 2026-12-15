import { randomUUID } from "node:crypto";
import type { AssessmentRequest, Turn } from "../../contracts/v0.ts";
import type { AbilityRecord, LearningHost, RouteSnapshot, TeacherHint, AssessmentJudgment } from "../../contracts/v03.ts";
import { coach, judgeEvidence } from "../../intelligence/learning.ts";
import type { HistoryStore } from "../../runtime/history.ts";
import { apply, type Graph } from "./graph.ts";

type Learning = LearningHost & {
  record(answer: Turn, request: AssessmentRequest, report: string, teacherHints?:TeacherHint[]): Promise<AssessmentJudgment>;
};

export function openLearning(store: HistoryStore, cards: { id: string; summary: string }[]): Learning {
  const { db } = store;
  db.exec(`
    CREATE TABLE IF NOT EXISTS route_log (
      id INTEGER PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id),
      at TEXT NOT NULL, action TEXT NOT NULL, title TEXT NOT NULL,
      graph TEXT NOT NULL, previous INTEGER
    );
    CREATE INDEX IF NOT EXISTS route_history ON route_log(conversation,id);
    CREATE TABLE IF NOT EXISTS ability_records (
      id TEXT PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id),
      turn TEXT NOT NULL REFERENCES turns(id), ability TEXT NOT NULL,
      entry TEXT NOT NULL, corrected TEXT, UNIQUE(turn,ability)
    );
    CREATE INDEX IF NOT EXISTS by_learner ON ability_records(conversation);
  `);

  function revision(id: string, version?: number) {
    const row = db.prepare(`
      SELECT id, graph, previous FROM route_log
      WHERE conversation=? AND (? IS NULL OR id=?) ORDER BY id DESC LIMIT 1
    `).get(id, version ?? null, version ?? null);
    const graph: Graph = row ? JSON.parse(String(row.graph)) : { nodes: [], links: [], branches: [] };
    return { graph, version: row ? Number(row.id) : 0, previous: row?.previous == null ? null : Number(row.previous) };
  }

  // Links organise work; they never grant access to another conversation.
  // Only an explicit request within the same named scope widens the view.
  function records(id: string, filter: Parameters<LearningHost["abilities"]>[1] = {}): AbilityRecord[] {
    const { scope, ability, dueOnly } = filter;
    store.conversation(id, scope);
    const named = scope && scope.kind !== "free" ? scope : undefined;
    const rows = db.prepare(`
      SELECT entry FROM ability_records a JOIN active_conversations c ON c.id=a.conversation
      WHERE (a.conversation=? OR (c.moved=0 AND c.scope->>'kind'=? AND c.scope->>'id'=?))
        AND (? IS NULL OR a.ability=?) ORDER BY a.rowid DESC
    `).all(id, named?.kind ?? null, named?.id ?? null, ability ?? null, ability ?? null);
    const now = new Date().toISOString();
    return rows.map(row => JSON.parse(String(row.entry)) as AbilityRecord)
      .filter(item => !dueOnly || (item.due && item.due <= now && item.status !== "withdrawn"));
  }

  function snapshot(id: string): RouteSnapshot {
    const evidence = records(id);
    const { branches, ...graph } = revision(id).graph;
    const history = db.prepare(`
      SELECT at,action,title FROM route_log WHERE conversation=?
      UNION ALL
      SELECT corrected,'correct',entry->>'goal' FROM ability_records
        WHERE conversation=? AND corrected IS NOT NULL
      ORDER BY at DESC
    `).all(id,id).map(row => ({ at: String(row.at), action: String(row.action), title: String(row.title) }));
    return { ...graph, returnPoint: branches.at(-1)?.point, history, evidence };
  }

  return {
    async route(id) { return snapshot(id); },
    async abilities(id, filter) { return records(id, filter); },
    async coaching(turn) {
      store.conversation(turn.conversationId, turn.scope);
      return coach({ turn, route: snapshot(turn.conversationId), availableCards: cards });
    },
    async changeRoute(id, action) {
      store.conversation(id);
      const at = new Date().toISOString();
      if (action.type === "correct") {
        if (!action.reason.trim()) throw new Error("请填写纠正说明。");
        const entry = records(id).find(record => record.id === action.evidenceId);
        if (!entry) throw new Error("当前对话中找不到这条证据。");
        entry.status = "withdrawn";
        delete entry.due;
        entry.reason += "\n用户纠正：" + action.reason.trim();
        db.prepare("UPDATE ability_records SET entry=?, corrected=? WHERE id=? AND corrected IS NULL")
          .run(JSON.stringify(entry), at, entry.id);
        return snapshot(id);
      }

      // Append instead of erasing history. Undo walks the graph lineage only;
      // it cannot revive withdrawn evidence or erase subsequent assessments.
      const current = revision(id);
      let graph = current.graph;
      let previous: number | null = current.version;
      let result: ReturnType<typeof apply>;
      if (action.type === "undo") {
        if (current.previous === null) throw new Error("尚无可撤回的路线变更。");
        const prior = revision(id, current.previous);
        graph = prior.graph;
        previous = prior.previous;
        result = { title: "撤回路线变更" };
      } else {
        result = apply(graph, action);
      }
      db.prepare("INSERT INTO route_log(conversation,at,action,title,graph,previous) VALUES(?,?,?,?,?,?)")
        .run(id, at, action.type, result.title, JSON.stringify(graph), previous);
      return { ...snapshot(id), restored: result.restored };
    },
    async record(answer, request, report, teacherHints) {
      const { conversationId, turnId, hints, ability = "explain" } = request;
      const original = store.answer(conversationId, turnId);
      if (answer.conversationId !== conversationId || answer.turnId !== turnId || answer.text !== original.text) {
        throw new Error("评估所用作答与会话原文不符。");
      }
      const goal = request.goal.trim();
      teacherHints ??=store.teacherHints(original,request.task);
      const result = judgeEvidence({ answer: original, goal, report, hints, teacherHints, ability, now: new Date().toISOString() });
      if (result.quote && !original.text.includes(result.quote)) {
        throw new Error("无法在公开作答中定位这条证据。");
      }
      const entry: AbilityRecord = {
        id: randomUUID(), conversationId, turnId, hints, task: request.task, ability, goal, ...result,
      };
      // Reassessing the same public turn cannot inflate the count or reset
      // a due date. A previously unparseable assessment may be completed.
      db.prepare(`
        INSERT INTO ability_records(id,conversation,turn,ability,entry) VALUES(?,?,?,?,?)
        ON CONFLICT(turn,ability) DO UPDATE SET entry=json_set(excluded.entry,'$.id',ability_records.id)
        WHERE ability_records.corrected IS NULL AND excluded.entry->>'verification' IS NULL
          AND (ability_records.entry->>'verification'='failed'
            OR (ability_records.entry->>'status'='insufficient' AND excluded.entry->>'status'<>'insufficient')
            OR (ability_records.entry->>'status'='partial' AND excluded.entry->>'status' IN ('supported','assisted','counter')))
      `).run(entry.id, conversationId, turnId, ability, JSON.stringify(entry));
      return result;
    },
  };
}
