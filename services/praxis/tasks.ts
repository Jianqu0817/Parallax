import { randomUUID } from "node:crypto";
import type { LibraryHost, PageBlock, SourceRef } from "../../contracts/v02.ts";
import type { Question, ResearchHost, ResearchTask } from "../../contracts/v04.ts";
import { mergeResearch, planResearch } from "../../intelligence/research.ts";
import type { HistoryStore } from "../../runtime/history.ts";
import { rankJobs, readExecution, runExperiment, searchPapers } from "./index.ts";
import { UserError } from "../../runtime/pi.ts";

type Step = "experiment" | "search";
type Job = {
  task: ResearchTask;
  state: { pending?: Step; denied: Step[]; experimentStarted?: boolean; reviewStarted?: boolean };
};
type Active = { controller: AbortController; done: Promise<void> };
type Reviewer = (system: string, prompt: string, signal: AbortSignal) => Promise<string>;
type Host = ResearchHost & { running(): boolean; close(): Promise<void> };
type MergeInput = NonNullable<Parameters<typeof mergeResearch>[1]>;
class ResearchIssue extends Error {}

function subset(sources: SourceRef[], allowed: SourceRef[]) {
  return sources.every(source => allowed.some(other =>
    source.resourceId === other.resourceId && source.revision === other.revision));
}

function readJob(row: Record<string, unknown>): Job {
  return { task: JSON.parse(String(row.body)), state: JSON.parse(String(row.state)) };
}

function parseReview(raw: string) {
  let output;
  try {
    output = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, ""));
  } catch {
    throw new ResearchIssue("审查报告不是完整 JSON，未将其记为证据。");
  }
  if (!Array.isArray(output?.reviews)) throw new ResearchIssue("独立审查未返回可核对的意见。");
  return {
    reviews: output.reviews.filter((r: unknown) => r && typeof r === "object") as MergeInput["reviews"],
    gaps: Array.isArray(output.gaps) ? output.gaps.filter((v: unknown) => typeof v === "string") : [],
    proposals: [output.counterexample, output.controls, output.predictions, output.stopWhen]
      .filter(value => typeof value === "string"),
  };
}

export function openResearch(
  store: HistoryStore, dataDir: string, library: LibraryHost, review: Reviewer, notify: (text: string) => void,
): Host {
  const { db } = store;
  const active = new Map<string, Active>();
  let closed = false;
  db.exec(`
    CREATE TABLE IF NOT EXISTS questions(id TEXT PRIMARY KEY, original TEXT NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS question_links(
      question TEXT REFERENCES questions(id), conversation TEXT REFERENCES conversations(id),
      PRIMARY KEY(question,conversation));
    CREATE TABLE IF NOT EXISTS research_tasks(
      id TEXT PRIMARY KEY, conversation TEXT REFERENCES conversations(id), body TEXT NOT NULL, state TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS tasks_by_conversation ON research_tasks(conversation);
  `);

  function requireAccess(id: string) {
    if (closed) throw new Error("宿主正在退出。");
    if (store.conversation(id) === "read") throw new Error("仅阅读权限不能执行受托研究。");
  }

  function questions(id: string): Question[] {
    // 跨会话共享原话，不泄露另一个会话的标识、资料或执行记录。
    return db.prepare(`SELECT q.* FROM questions q JOIN question_links l ON q.id=l.question
      WHERE l.conversation=? ORDER BY l.rowid DESC`).all(id).map(row => ({
      id: String(row.id), original: String(row.original), created: String(row.created), conversationIds: [id],
    }));
  }

  function question(id: string, questionId: string) {
    const saved = questions(id).find(q => q.id === questionId);
    if (!saved) throw new Error("当前会话尚未关联这个问题。");
    return saved;
  }

  function load(id: string, taskId: string) {
    const row = db.prepare("SELECT body,state FROM research_tasks WHERE id=? AND conversation=?").get(taskId, id);
    if (!row) throw new Error("当前会话找不到这项委托。");
    return readJob(row);
  }

  function checkpoint({ task, state }: Job, detail: string, status: ResearchTask["status"] = "running") {
    task.stage = detail;
    task.status = status;
    task.checkpoints.push({ at: new Date().toISOString(), detail });
    db.prepare(`INSERT INTO research_tasks VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET body=excluded.body, state=excluded.state`)
      .run(task.id, task.conversationId, JSON.stringify(task), JSON.stringify(state));
  }

  // 意外退出后不自动联网、不重启实验；恢复由用户发起。
  for (const row of db.prepare("SELECT body,state FROM research_tasks WHERE json_extract(body,'$.status')='running'").all()) {
    checkpoint(readJob(row), "上次运行中断，恢复时将先核对回执。", "paused");
  }

  function wait(job: Job, step: Step) {
    job.state.pending = step;
    job.task.approval = step === "search"
      ? "仅向 Crossref 发送检索词：" + job.task.publicQuery
      : "运行固定排序合成实验，并在本地实验目录保存结果。";
    checkpoint(job, "等待批准：" + job.task.approval, "waiting");
  }

  async function execute(job: Job, signal: AbortSignal, grant?: Step) {
    const { task, state } = job;
    const id = task.conversationId;
    function check() {
      signal.throwIfAborted();
      requireAccess(id);
    }
    check();
    const { original } = question(id, task.questionId);
    // LibraryHost 的 [] 表示全库，而研究委托的 [] 明确表示不读取资料。
    if (task.sources.length && !task.evidence) {
      const result = await library.searchSources(id, { query: original + "\n" + task.scope, sources: task.sources });
      check();
      if (!subset(result.evidence.map(item => item.anchor), task.sources)) throw new ResearchIssue("检索超出委托范围。");
      task.evidence = result;
      checkpoint(job, `已查指定版本，找到 ${result.evidence.length} 处引文。`);
    }
    const pages: PageBlock[] = [];
    for (const { anchor } of task.evidence?.evidence ?? []) {
      if (pages.some(p => p.page === anchor.page && subset([anchor], [p]))) continue;
      const { resourceId, revision, page } = anchor;
      const { text } = await library.pageView(id, { resourceId, revision, page });
      check();
      pages.push({ resourceId, revision, page, text, title: "" });
    }
    const plan = planResearch({
      original, scope: task.scope,
      test: task.experiment ? {
        kind: "rank", jobs: rankJobs, quantifier: task.experiment === "rank-always" ? "always" : "sometimes",
      } : undefined,
    }, task.evidence, pages);
    if (!task.plan) {
      const design = plan.test;
      task.plan = [
        ...Object.values(plan.checks), design?.hypothesis, design?.alternative, design?.controls,
        design?.criterion, plan.stopWhen,
      ].filter(Boolean).join("\n");
      checkpoint(job, "已整理待核问题、对照条件和停止判据。");
    }

    const input: MergeInput = { exhausted: true };
    const notes = [...plan.limitations];
    if (task.experiment && !state.denied.includes("experiment")) {
      let record = state.experimentStarted ? await readExecution(dataDir, task.id) : null;
      check();
      if (!record) {
        if (task.artifact) throw new ResearchIssue("已完成实验的产物缺失，未重新执行。");
        if (grant !== "experiment") return wait(job, "experiment");
        state.experimentStarted = true;
        checkpoint(job, "已批准，正在执行合成回放。");
        await runExperiment(dataDir, task.id, signal);
        record = await readExecution(dataDir, task.id);
      }
      if (!record) throw new ResearchIssue("找不到实验回执。");
      input.executed = { receiptId: task.id, artifact: record.path, observation: record.observation };
      const result = mergeResearch(plan, input);
      if (!result.observation || (task.artifact && task.observation !== record.summary)) {
        throw new ResearchIssue("合成回放的轨迹与对照或已存回执不一致。");
      }
      if (!task.artifact) {
        task.artifact = record.path;
        task.observation = record.summary;
        task.inference = result.inference ?? undefined;
        checkpoint(job, "已核对合成回放：" + record.path);
      }
      check();
    }

    if (task.publicQuery && !task.papers && !state.denied.includes("search")) {
      if (grant !== "search") return wait(job, "search");
      checkpoint(job, "已批准，正在检索 Crossref 题录。");
      task.papers = await searchPapers(task.publicQuery, signal);
      checkpoint(job, `已获取 ${task.papers.length} 条题录，未核对全文。`);
      check();
    }
    if (task.papers) notes.push("Crossref 仅提供题录线索，未作为论文原文证据。");

    const suggestions: string[] = [];
    if (task.review) {
      if (!plan.facts.length) {
        notes.push("未选中可核对的原文，未调用模型审查。");
      } else if (state.reviewStarted) {
        notes.push("上次审查已提交但未取得有效回执，未重复调用模型。");
      } else {
        // 先记下外部请求，避免进程中断后自动重复收费。
        state.reviewStarted = true;
        checkpoint(job, "正在独立审查选中的原文。");
        const raw = await review(plan.review.systemPrompt +
          " reviews 每项的 anchor 必须是 sources 中完整未改的对象；conditions、reason 各为一个非空字符串。" +
          "不支持也不反对命题的材料只列为 gaps，不得强作证据。提案不能声称实验已执行。", plan.review.prompt, signal);
        check();
        const parsed = parseReview(raw);
        input.reviews = parsed.reviews;
        notes.push(...parsed.gaps);
        suggestions.push(...parsed.proposals);
      }
    }
    const merged = mergeResearch(plan, input);
    const opinion = (r: typeof merged.reviews[number]) =>
      `第 ${r.anchor.page} 页「${r.anchor.quote}」｜${r.stance === "support" ? "支持" : "反对"}：${r.conditions}；${r.reason}`;
    task.reviewText = [...merged.reviews.map(opinion),
      ...suggestions.map(text=>"待验证的模型提案："+text)].join("\n") || undefined;
    task.conflicts = merged.conflicts.map(opinion);
    task.inference = merged.inference ?? undefined;
    if (!merged.observation && !merged.reviews.length) notes.push("现有材料不足以判断原命题。");
    task.gaps = [...new Set([...merged.gaps, ...notes])];
    checkpoint(job, merged.stop === "sufficient" ? "核查完成，已取得判别证据。" : "已完成获准步骤，结论仍待核。", "completed");
    notify(task.stage);
  }

  function launch(job: Job, grant?: Step) {
    const { task, state } = job;
    requireAccess(task.conversationId);
    delete task.error;
    delete task.approval;
    delete state.pending;
    checkpoint(job, "正在核对委托范围与已有进度。");
    const controller = new AbortController();
    const done = Promise.resolve().then(() => execute(job, controller.signal, grant)).catch(error => {
      if (controller.signal.aborted || store.conversation(task.conversationId) === "read") {
        checkpoint(job, "已暂停，保留已完成步骤。", "paused");
      } else {
        task.error = error instanceof ResearchIssue || error instanceof UserError ? error.message
          : "未能完成此步：" + task.stage + " 已保留此前的回执。";
        checkpoint(job, task.error, "failed");
        notify(task.error);
      }
    }).finally(() => {
      if (active.get(task.id)?.controller === controller) active.delete(task.id);
    });
    active.set(task.id, { controller, done });
    return structuredClone(task);
  }

  return {
    running: () => active.size > 0,
    async research(id) {
      store.conversation(id);
      const tasks = db.prepare("SELECT body FROM research_tasks WHERE conversation=? ORDER BY rowid DESC")
        .all(id).map(row => JSON.parse(String(row.body)));
      return { questions: questions(id), tasks };
    },
    async saveQuestion(id, original, questionId) {
      store.conversation(id);
      if (questionId === undefined) {
        if (!original.trim()) throw new Error("请保留问题原话。");
        questionId = randomUUID();
        db.prepare("INSERT INTO questions VALUES(?,?,?)").run(questionId, original, new Date().toISOString());
      } else if (!db.prepare("SELECT id FROM questions WHERE id=?").get(questionId)) {
        throw new Error("找不到这个问题。");
      }
      db.prepare("INSERT OR IGNORE INTO question_links VALUES(?,?)").run(questionId, id);
      const saved = question(id, questionId);
      store.touch(id, saved.original);
      return saved;
    },
    async startResearch(id, request) {
      requireAccess(id);
      question(id, request.questionId);
      const { scope, experiment, publicQuery } = request;
      if (!scope.trim()) throw new Error("请指定研究范围。");
      if (experiment !== undefined && experiment !== "rank-always" && experiment !== "rank-sometimes") {
        throw new Error("只允许运行固定排序合成实验。");
      }
      const sources = request.sources.map(({ resourceId, revision }) => ({ resourceId, revision }));
      if (sources.length && !subset(sources, (await library.library(id)).filter(d => d.stage !== "failed"))) {
        throw new Error("当前会话未授权所选资料版本。");
      }
      const task: ResearchTask = {
        id: randomUUID(), conversationId: id, questionId: request.questionId, scope, sources,
        experiment, publicQuery: publicQuery?.trim() || undefined, review: request.review === true,
        status: "running", stage: "", checkpoints: [],
      };
      return launch({ task, state: { denied: [] } });
    },
    async controlResearch(id, taskId, action) {
      if (closed) throw new Error("宿主正在退出。");
      let job = load(id, taskId);
      const { status } = job.task;
      if (status === "completed" || status === "cancelled") throw new Error("委托已结束。");
      const worker = active.get(taskId);
      if (worker?.controller.signal.aborted) throw new Error("正在暂停，请稍后操作。");
      if (action.type === "resume") {
        if (status !== "paused" && status !== "failed") throw new Error("任务未暂停。");
        return launch(job);
      }
      if (action.type === "approve" || action.type === "deny") {
        const step = job.state.pending;
        if (status !== "waiting" || !step) throw new Error("没有待批准的操作。");
        if (action.type === "approve") return launch(job, step);
        job.state.denied.push(step);
        delete job.state.pending;
        delete job.task.approval;
        checkpoint(job, step === "experiment" ? "已拒绝合成实验。" : "已拒绝公开检索。", "paused");
        return job.task;
      }
      if (action.type === "narrow") {
        if (!action.scope.trim() || !subset(action.sources, job.task.sources)
          || (action.publicQuery?.trim() && !job.task.publicQuery)) {
          throw new Error("调整只能收窄当前委托，不能新增资料或公开检索。");
        }
      } else if (action.type !== "cancel" && action.type !== "pause") {
        throw new Error("未知的委托操作。");
      }

      if (worker && status === "running") {
        worker.controller.abort();
        await worker.done;
        job = load(id, taskId);
      }
      delete job.state.pending;
      delete job.task.approval;
      if (action.type === "cancel") {
        checkpoint(job, "已停止后续工作，保留已有回执。", "cancelled");
      } else if (action.type === "pause") {
        if (job.task.status !== "paused") checkpoint(job, "已暂停。", "paused");
      } else if (action.type === "narrow") {
        job.task.scope = action.scope;
        job.task.sources = action.sources.map(({ resourceId, revision }) => ({ resourceId, revision }));
        if (!job.task.papers && action.publicQuery !== undefined) {
          job.task.publicQuery = action.publicQuery.trim() || undefined;
        }
        delete job.task.plan;
        delete job.task.evidence;
        checkpoint(job, "已收窄：" + action.scope, "paused");
        if (status !== "paused" && status !== "failed" && store.conversation(id) !== "read") return launch(job);
      }
      return job.task;
    },
    async close() {
      closed = true;
      const workers = [...active.values()];
      for (const worker of workers) worker.controller.abort();
      await Promise.all(workers.map(worker => worker.done));
    },
  };
}
