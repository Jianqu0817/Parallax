import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { AgentContext } from "./agentContext.ts";
import type { openAgentWorkspace } from "./agentWorkspace.ts";
import type { AuthorizedScope, openLibrary } from "./library.ts";
import { libraryTools } from "./libraryTools.ts";
import { studioTools } from "./studioTools.ts";
import { executionTools, type ProjectResources } from "./executionTools.ts";
import { fileTools } from "./fileTools.ts";

type Agent = ReturnType<typeof openAgentWorkspace>;
function assignments(ctx:AgentContext,agent:Agent,scope:AuthorizedScope) {
  const {jobs}=agent;
  const conversation=ctx.turn.conversationId;
  const tools:ToolDefinition[]=[];
  const effect={refresh:["tasks" as const]};
  function writable() {
    ctx.signal.throwIfAborted();
    if(ctx.access()==="read" || ctx.writesBlocked()) throw Error("当前没有启动新任务的权限。");
  }
  if (ctx.access()!=="read" && !ctx.root && !scope.explicit && !ctx.turn.materialPrompt &&
      ctx.files.roots.some(root=>root.kind==="directory")) {
    tools.push(defineTool({
      name:"bind_workspace",label:"绑定工作区",executionMode:"sequential",
      description:"仅当用户明确希望长期绑定时使用。本轮明确给出的文件夹，自下一轮可持续使用。临时导入只用 import_sources。绑定不自动开启项目指令和同步。",
      parameters:Type.Object({path:Type.String({minLength:1})}),
      execute(id,{path}) {
        return ctx.run(id,"绑定工作区",async()=>{
          writable();
          const root=await ctx.files.resolvePath(path,"directory");
          if (!ctx.files.roots.some(item=>item.kind==="directory" && item.path===root))
            throw Error("请明确给出希望长期绑定的目录。");
          const target=ctx.turn.scope.kind==="free"?"当前对话":"当前空间的所有对话";
          if (!await ctx.approve("允许"+target+"持续读取此目录并按需新建文件？",
              root+"\n自下一轮生效，可在设置中解除。覆盖、移动、删除和执行命令仍需逐次确认。")) {
            ctx.declineWrite("已拒绝长期绑定。");
            throw Error("未绑定工作区。");
          }
          writable();
          await agent.bindFromChat(conversation,root,ctx.signal);
          return {data:{root,activeFrom:"next_turn"},detail:"已绑定 "+root,effect:{refresh:["files"]}};
        });
      },
    }));
  }
  if (ctx.access()!=="read" && (scope.docs.length || ctx.files.roots.length || ctx.online)) {
    tools.push(defineTool({
      name:"parallel_review",label:"分开核查原文",executionMode:"sequential",
      description:"仅在用户明确委托多页独立核查时使用，普通对照阅读不用。给每页一个独立、只读的模型会话，最多同时两路，先确认。提交前不必替核查者逐页预读。",
      parameters:Type.Object({
        question:Type.String({minLength:1,maxLength:2000}),
        pages:Type.Array(Type.Object({resourceId:Type.String(), revision:Type.String(), page:Type.Integer({minimum:1})}),{minItems:2,maxItems:6}),
      }),
      execute(id,{question,pages}) {
        return ctx.run(id,"分开核查原文",async()=>{
          writable();
          if (!pages.every(ctx.allows)) throw Error("只能使用本轮已授权资料。");
          if (new Set(pages.map(p=>p.resourceId+":"+p.page)).size!==pages.length) throw Error("请勿重复委托同一页。");
          const docs=await jobs.reviewPages(conversation,pages);
          const summary=docs.map(d=>d.title+" · 第 "+d.page+" 页").join("\n");
          if (!await ctx.approve("发送指定页给主模型进行 "+pages.length+" 次独立核查（可能计费）？",question+"\n"+summary)) {
            ctx.declineWrite("拒绝了本轮后台核查。");
            throw Error("未启动核查。");
          }
          writable();
          await jobs.reviewPages(conversation,pages);
          writable();
          const job=jobs.start(conversation,question,{kind:"review",pages,reports:{}});
          const detail="已在后台开始，进度和结果会在工作区自动更新。";
          return {data:{...job,detail},detail,effect};
        });
      },
    }));
  }
  tools.push(defineTool({
    name:"workspace_jobs",label:"工作区任务",executionMode:"sequential",
    description:"查看本对话后台任务。已知 id 时用 result 直接取状态和结果，不必先 list 或反复轮询。pause 暂停，resume 继续；sync 增量导入绑定目录的 PDF、MD、TXT，不修改原件。",
    parameters:Type.Object({action:Type.Enum(["list","result","sync","pause","resume"]),id:Type.Optional(Type.String()),
      grant:Type.Optional(Type.Enum(["conversation","project","domain"]))}),
    execute(call,{action,id,grant="conversation"}) {
      return ctx.run(call,"工作区任务",async()=>{
        if (action==="sync") {
          writable();
          if (!ctx.root || scope.explicit) throw Error("请先绑定工作区，并在未限制选段或文档的对话中同步。");
          if (!await ctx.approve("同步目录至"+({conversation:"当前对话",project:"当前项目共享库",domain:"领域共享库"})[grant]+"？",ctx.root)) {
            ctx.declineWrite("拒绝了本轮目录同步。");
            throw Error("没有开始同步。");
          }
          writable();
          const {jobs}=await agent.change(conversation,{type:"sync",grant});
          return {data:jobs.find(task=>task.kind==="sync"),detail:"已提交增量同步。",effect};
        }
        const items=await jobs.list(conversation,ctx.allows);
        if (action==="list") {
          ctx.track([]);
          const data=items.map(({result,...meta})=>meta);
          return {data,detail:data.length+" 项任务",effect};
        }
        const found=items.find(item=>item.id===id);
        if (!id || !found) throw Error("未找到本轮可用的任务。");
        const task=jobs.get(conversation,id);
        if (action==="result") {
          ctx.track(task.assignment.kind==="review" ? task.assignment.pages : []);
          return {data:found,detail:found.detail,effect};
        }
        if (action==="resume") {
          writable();
          if (!await ctx.approve("继续后台任务？未完成页可能重新计费",found.title)) {
            ctx.declineWrite("拒绝了本轮继续任务。");
            throw Error("未恢复。");
          }
          writable();
        }
        await agent.change(conversation,{type:action,id});
        const {status}=jobs.get(conversation,id).job;
        return {data:{id,status},detail:action==="pause"?"已暂停":"已恢复",effect};
      });
    },
  }));
  return tools;
}

export function registerAssistant(ctx:AgentContext,library:ReturnType<typeof openLibrary>,scope:AuthorizedScope,
  agent:Agent,resources:ProjectResources={instruction:"",skills:[]}):ToolDefinition[] {
  if (scope.disabled) return studioTools(ctx);
  return [
    ...libraryTools(ctx,library,scope),
    ...studioTools(ctx),
    ...fileTools(ctx),
    ...executionTools(ctx,resources),
    ...assignments(ctx,agent,scope),
  ];
}
