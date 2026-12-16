import { randomUUID } from "node:crypto";
import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { Turn } from "../contracts/v0.ts";
import type { DialecticaEntry, LocalNote, SpaceEdit, WorkspaceState } from "../contracts/rc2.ts";
import type { SourceRef } from "../contracts/v02.ts";
import type { ReturnPoint, RouteAction, RouteSnapshot } from "../contracts/v03.ts";
import type { ResearchRequest, ResearchTask } from "../contracts/v04.ts";
import type { AgentContext } from "./agentContext.ts";

const text = Type.String({ minLength: 1 });
const optional = Type.Optional(text);
const ids = Type.Optional(Type.Array(text));
const source = Type.Object({ resourceId: text, revision: text });

function required(value: string | undefined, name: string) {
  if (!value?.trim()) throw new Error("请指定" + name + "。");
  return value.trim();
}

// Return points stay local: neither drafts nor the reader's other open tabs are tool results.
function returnPoint(turn: Turn, state: WorkspaceState): ReturnPoint {
  const doc = turn.selection ?? state.source;
  const page = doc && {
    resourceId: doc.resourceId, revision: doc.revision,
    page: turn.selection?.page ?? state.currentPage ?? 1,
  };
  const key = page && page.resourceId + "@" + page.revision + "#" + page.page;
  return {
    page: page ?? undefined, selection: turn.selection,
    scrollTop: key ? state.scrollByDocPage?.[key] ?? 0 : 0,
    draft: state.draftText ?? "", activity: state.activity ?? turn.activity,
    customInstruction: state.customInstruction ?? turn.customInstruction,
    helpCeiling: state.helpCeiling === null ? undefined : state.helpCeiling ?? turn.helpCeiling,
  };
}

function routeView(route: RouteSnapshot) {
  return { nodes: route.nodes, current: route.current, proposal: route.proposal, canReturn: !!route.returnPoint };
}

function taskView(task: ResearchTask) {
  const { id, questionId, status, stage, scope, sources, approval, error } = task;
  return { id, questionId, status, stage, scope, sources, approval, error };
}

export function studioTools(ctx: AgentContext): ToolDefinition[] {
  const { turn, host, signal } = ctx;
  const conversation = turn.conversationId;

  function writable() {
    signal.throwIfAborted();
    if (ctx.writesBlocked()) throw new Error("本轮已拒绝写入，请继续其余讨论。");
    if (ctx.access() === "read") throw new Error("当前为仅阅读，未更改工作台。");
  }

  async function confirm(operation: string, target: string) {
    writable();
    if (!await ctx.approve(operation, target)) {
      signal.throwIfAborted();
      const message = "已拒绝：" + operation;
      ctx.declineWrite(message);
      throw new Error(message);
    }
    writable();
  }

  const spaces = defineTool({
    name: "organize_spaces", label: "整理思考空间", executionMode: "sequential",
    description: "list 查领域、项目、课程目录，不读取其他对话。按用户要求 create 新建，rename 改名，domains 设置项目或课程的完整关联领域列表，archive 归档，restore 取消归档。不移动对话。",
    parameters: Type.Object({
      action: Type.Enum(["list", "create", "rename", "domains", "archive", "restore"]),
      kind: Type.Optional(Type.Enum(["domain", "project", "course"])),
      id: optional, name: optional, domainIds: ids,
    }),
    execute(callId, { action, kind, id, name, domainIds }) {
      return ctx.run(callId, "整理思考空间", async () => {
        const directory = (await host.listSpaces()).filter(space => !space.deleted);
        ctx.track([]);
        if (action === "list") {
          return { data: { current: turn.scope, spaces: directory }, detail: directory.length + " 个空间" };
        }
        writable();
        const labels = { domain: "领域", course: "课程", project: "项目" };
        const domains = (domainIds ?? []).map(domainId => {
          const entry = directory.find(space => space.kind === "domain" && space.id === domainId);
          if (!entry) throw new Error("找不到指定领域，请先查看目录。");
          return entry.name;
        });
        let edit: SpaceEdit;
        if (action === "create") {
          if (!kind) throw new Error("请选择领域、项目或课程。");
          const title = required(name, "名称");
          edit = { type: "create", kind, name: title, domainIds };
          if (domains.length) await confirm("创建并关联领域", labels[kind] + "「" + title + "」将共享以下领域的授权资料和记忆：" + domains.join("、"));
        } else {
          const entry = directory.find(space => space.id === id);
          if (!entry) throw new Error("请先查看目录并指定空间 ID。");
          const title = labels[entry.kind] + "「" + entry.name + "」";
          if (action === "domains") {
            if (!domainIds) throw new Error("请提供完整领域列表；传 [] 解除全部关联。");
            edit = { type: "domains", id: entry.id, domainIds };
            await confirm("调整领域共享范围", title + " 将改为关联：" + (domains.join("、") || "无") + "。这会改变可查阅的共享资料和记忆。");
          } else if (action === "rename") {
            edit = { type: "rename", id: entry.id, name: required(name, "新名称") };
            await confirm("重命名空间", title + " → " + edit.name);
          } else if (action === "archive" || action === "restore") {
            edit = { type: action, id: entry.id };
            await confirm(action === "archive" ? "归档空间" : "恢复已归档空间", title);
          } else throw new Error("不支持这种空间操作。");
        }
        writable();
        if (edit.type==="domains" && turn.scope.kind!=="free" && edit.id===turn.scope.id && ctx.deferDomains) {
          ctx.deferDomains(edit.id, edit.domainIds);
          return {data:{pending:true},detail:"本轮成功结束后更新当前空间的领域关联。"};
        }
        const data = await host.changeSpace(edit);
        return { data, detail: labels[data.kind] + " · " + data.name, effect: { refresh: ["spaces", "library", "memory"] } };
      });
    },
  });

  const route = defineTool({
    name: "study_route", label: "学习路线", executionMode: "sequential",
    description: "查看当前路线 list；调整整条路线先 propose 提议 title、reason、steps，等学生在界面选择。按用户要求 add 添加单项任务，requires 传先备节点 ID；branch 临时补课并保存返回点，return 回主线。visit 跳转、pause 暂停、resume 恢复、skip 跳过均需 nodeId。跳过不代表掌握。",
    parameters: Type.Object({
      action: Type.Enum(["list", "propose", "add", "visit", "pause", "resume", "skip", "branch", "return"]),
      title: optional, reason: optional, steps: ids, requires: ids, nodeId: optional,
    }),
    execute(callId, { action, title, reason, steps, requires, nodeId }) {
      return ctx.run(callId, "学习路线", async () => {
        const current = await host.route(conversation);
        ctx.track([]);
        if (action === "list") return { data: routeView(current), detail: current.nodes.length + " 个任务" };
        writable();
        let edit: RouteAction;
        if (action === "propose") {
          if (!steps?.length || steps.some(step => !step.trim())) throw new Error("请列出学习步骤。");
          edit = { type: action, proposal: { title: required(title, "路线名称"), reason: required(reason, "调整理由"), steps } };
          if (current.proposal) await confirm("替换待确认的路线建议", current.proposal.title + " → " + steps.join(" → "));
        } else if (action === "branch") {
          const point = returnPoint(turn, await host.loadWorkspace(conversation));
          edit = { type: action, point, title: required(title, "补课主题") };
        } else if (action === "return") {
          edit = { type: action };
        } else if (action === "add") {
          edit = { type: action, title: required(title, "任务名称"), requires };
        } else if (action === "visit" || action === "pause" || action === "resume" || action === "skip") {
          edit = { type: action, nodeId: required(nodeId, "节点 ID") };
        } else throw new Error("请在路线面板中选择操作。");
        writable();
        const updated = await host.changeRoute(conversation, edit);
        return {
          data: routeView(updated),
          detail: action === "propose" ? "已提出建议，等待选择" : updated.history[0].title,
          effect: { refresh: ["route"], restored: updated.restored },
        };
      });
    },
  });

  function checkSources(refs: SourceRef[]) {
    if (!refs.every(ref => ctx.allows(ref))) throw new Error("委托涉及本轮未获授权或已换版的资料。");
  }

  async function approveResearch(request: ResearchRequest, original: string, resume: boolean) {
    checkSources(request.sources);
    if (request.publicQuery && !ctx.online) throw new Error("当前已关闭联网检索。");
    const docs = request.sources.length ? await host.library(conversation) : [];
    const titles = request.sources.map(ref => {
      const doc = docs.find(item => item.resourceId === ref.resourceId && item.revision === ref.revision);
      if (!doc) throw new Error("所选资料已不可用。");
      return doc.title + "（版本 " + doc.revision + "）";
    });
    await confirm(resume ? "恢复后台研究" : "开始后台研究", [
      "问题：" + original, "范围：" + request.scope, "资料：" + (titles.join("、") || "不读资料库"),
      request.review && "独立审查会将相关原文发送给已配置的模型，可能计费。",
      request.publicQuery && "另待批准的 Crossref 公开检索：" + request.publicQuery,
      request.experiment && "另待批准的本地固定排序合成实验：" + request.experiment,
    ].filter(Boolean).join("\n"));
    checkSources(request.sources);
  }

  const research = defineTool({
    name: "research_desk", label: "研究问题与委托", executionMode: "sequential",
    description: "list 看本对话的问题和任务，inspect 凭 taskId 看结果。save 保存本轮问题原话（original 可选逐字片段）；link 用用户给的 questionId 关联旧问题。明确委托时 start 需 questionId、scope，sources 只传本轮要查的版本，省略则不读库；review 请求额外模型审查，publicQuery 仅公开关键词，experiment 仅固定排序合成回放。pause/resume 用 taskId。启动与恢复需确认；实验和检索审批只能由用户在任务面板操作。运行中不代表完成。",
    parameters: Type.Object({
      action: Type.Enum(["list", "inspect", "save", "link", "start", "pause", "resume"]),
      original: optional, questionId: optional, taskId: optional, scope: optional,
      sources: Type.Optional(Type.Array(source)), review: Type.Optional(Type.Boolean()),
      publicQuery: optional, experiment: Type.Optional(Type.Enum(["rank-always", "rank-sometimes"])),
    }),
    execute(callId, { action, original, questionId, taskId, scope, sources, review, publicQuery, experiment }) {
      return ctx.run(callId, "研究问题与委托", async () => {
        const { questions, tasks } = await host.research(conversation);
        ctx.track([]);
        if (action === "list") {
          const visible = tasks.filter(task => task.sources.every(ref => ctx.allows(ref)));
          ctx.track(visible.flatMap(task => task.sources));
          return {
            data: { questions, tasks: visible.map(taskView) },
            detail: questions.length + " 个问题，" + visible.length + " 项可查看委托",
          };
        }
        const effect = { refresh: ["research" as const] };
        if (action === "save" || action === "link") {
          writable();
          if (turn.materialPrompt) throw new Error("不能把自动生成的选段请求当作用户原话。");
          let saved;
          if (action === "link") {
            const key = required(questionId, "已有问题 ID");
            if (!turn.text.includes(key)) throw new Error("请用户在本轮给出要关联的问题 ID。");
            await confirm("关联已有研究问题", "将问题 " + key + " 的原话共享到当前对话。");
            saved = await host.saveQuestion(conversation, "", key);
          } else {
            const quote = original ?? turn.text;
            if (!turn.text.includes(quote)) throw new Error("请直接引用本轮问题原话，不要改写。");
            if (quote !== turn.text) await confirm("保存问题原话", quote);
            saved = await host.saveQuestion(conversation, quote);
          }
          return { data: saved, detail: action === "link" ? "已关联问题" : "已保存问题", effect };
        }
        const task = tasks.find(item => item.id === taskId);
        if (action === "inspect") {
          if (!task) throw new Error("此对话找不到该任务。");
          checkSources(task.sources);
          ctx.track(task.sources);
          const { plan, reviewText, observation, inference, gaps, conflicts, papers, evidence } = task;
          return {
            data: { ...taskView(task), plan, reviewText, observation, inference, gaps, conflicts, papers, sourceSearch: evidence },
            detail: task.stage,
          };
        }
        writable();
        let result: ResearchTask;
        if (action === "start") {
          const question = questions.find(item => item.id === questionId);
          if (!question) throw new Error("请先保存或关联问题，并指定 questionId。");
          const request: ResearchRequest = {
            questionId: question.id, scope: required(scope, "研究范围"), sources: sources ?? [], review, publicQuery, experiment,
          };
          await approveResearch(request, question.original, false);
          result = await host.startResearch(conversation, request);
        } else {
          if (!task) throw new Error("此对话找不到该任务。");
          if (action === "resume") {
            const question = questions.find(item => item.id === task.questionId);
            if (!question) throw new Error("此对话尚未关联这个问题。");
            await approveResearch(task, question.original, true);
          }
          if (action !== "pause" && action !== "resume") throw new Error("请在研究面板中选择操作。");
          result = await host.controlResearch(conversation, task.id, { type: action });
        }
        return { data: { id: result.id, status: result.status, stage: result.stage }, detail: result.stage, effect };
      });
    },
  });
  const memory = defineTool({
    name: "study_memory", label: "记忆中心", executionMode: "sequential",
    description: "search 在允许的范围按 query 查可引用记忆；有反证时如实说明。只有用户明确要求才可用 idea 或 preference 将用户这次完整发言原样保存为想法或长期偏好，需确认。可传当前已关联的 questionId。选段、实验用 keep_evidence。",
    parameters: Type.Object({
      action: Type.Enum(["search", "idea", "preference"]), query: optional, questionId: optional,
    }),
    execute(callId, { action, query, questionId }) {
      return ctx.run(callId, "记忆中心", async () => {
        if (action === "search") {
          const result = await ctx.memory.project(conversation, required(query, "检索词"), 6000,
            false, questionId ?? turn.recall?.questionId, value => value.length, ctx.allows, turn.turnId);
          ctx.track([], result.ids);
          return { data: { records: result.context }, detail: "找到 " + result.ids.length + " 条可引用记忆" };
        }
        if (turn.materialPrompt || turn.text === turn.selection?.quote) throw new Error("不能把资料摘录当作用户的想法或偏好。");
        const preference = action === "preference";
        await confirm(preference ? "将这次发言记为长期偏好" : "保存这次发言为我的想法", turn.text);
        await ctx.memory.updateMemory(conversation, {
          type: "save", item: {
            kind: action, text: turn.text, turnId: turn.turnId, questionId, stable: preference || undefined,
          },
        });
        return { data: { saved: true }, detail: preference ? "已保存长期偏好" : "已保存本轮原话", effect: { refresh: ["memory"] } };
      });
    },
  });

  const notebook = defineTool({
    name: "study_notebook", label: "课堂笔记与辨析", executionMode: "sequential",
    description: "按用户要求在当前对话 note 追加一条署名小Z的笔记，text 填正文；verify 用原文选段创建辨析待核项，text 填待验证的问题。没有选段时需用户明确确认本次完整发言是自己的判断。不会覆盖学生草稿或写入长期记忆。",
    parameters: Type.Object({ action: Type.Enum(["note", "verify"]), text }),
    execute(callId, { action, text }) {
      return ctx.run(callId, action === "note" ? "添加笔记" : "建立辨析待核项", async () => {
        writable();
        const anchor = turn.selection;
        const content = required(text, "内容");
        if (action === "verify" && !anchor) {
          if (turn.materialPrompt) throw new Error("请先选取原文或提供自己的判断。");
          await confirm("将本次发言作为我的判断进入辨析", turn.text + "\n\n小Z提出的待核问题：" + content);
        }
        const state = await host.loadWorkspace(conversation);
        writable();
        const id = randomUUID();
        const createdAt = Date.now();
        if (action === "note") {
          const note: LocalNote = {
            id, createdAt, author: "agent", text: "小Z：" + content,
            resourceId: anchor?.resourceId, revision: anchor?.revision, page: anchor?.page, quote: anchor?.quote,
            sourceTitle: anchor && state.source?.resourceId === anchor.resourceId &&
              state.source.revision === anchor.revision ? state.source.title : undefined,
          };
          await host.saveWorkspace(conversation, { localNotes: [note, ...state.localNotes ?? []] });
          return { data: { id, saved: true }, detail: "已追加小Z的笔记", effect: { note } };
        }
        const dialectica: DialecticaEntry = {
          id, createdAt, origin: anchor ? "excerpt" : "student",
          originalClaim: anchor ? anchor.quote || "第 " + anchor.page + " 页框选区域" : turn.text,
          relatedAnchor: anchor, status: "open", aiJudgment: "", consensus: [], disputedPremises: [],
          supportingEvidence: [], opposingEvidence: [], verificationQuestions: [content], revisions: [],
        };
        await host.saveWorkspace(conversation, {
          dialecticaItems: [dialectica, ...state.dialecticaItems ?? []], activeDialecticaId: id,
        });
        return { data: { id, saved: true, origin: dialectica.origin }, detail: "已添加待核问题", effect: { dialectica } };
      });
    },
  });

  const canWrite = ctx.access() !== "read";
  if (turn.sources?.length === 0) return canWrite && turn.selection ? [notebook] : [];
  return canWrite ? [spaces, route, research, memory, notebook] : [spaces, route, research, memory];
}
