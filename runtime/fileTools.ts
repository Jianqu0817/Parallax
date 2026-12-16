import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { openJournal } from "../services/fileJournal/index.ts";
import type { AgentContext } from "./agentContext.ts";

const path = Type.String({ minLength: 1, description: "已绑定工作区内的相对或绝对路径。" });
const effect = { refresh: ["files" as const] };

export function fileTools(ctx: AgentContext): ToolDefinition[] {
  if (!ctx.root || !ctx.files.inWorkspace(ctx.root)) return [];

  function writable() {
    ctx.signal.throwIfAborted();
    if (ctx.writesBlocked()) throw new Error("本轮已拒绝写入，请继续其余讨论。");
    if (ctx.access() === "read") throw new Error("当前为仅阅读，未改动文件。");
  }

  async function confirm(operation: string, target: string) {
    writable();
    if (!await ctx.approve(operation, target)) {
      ctx.signal.throwIfAborted();
      const message = "已拒绝：" + operation;
      ctx.declineWrite(message);
      throw new Error(message);
    }
    writable();
    return true;
  }

  const journal = openJournal(ctx.dataDir, ctx.root, ctx.signal, writable);
  const tools: ToolDefinition[] = [defineTool({
    name: "file_history", label: "查看文件历史", executionMode: "sequential",
    description: "查看本工作区的文件变更及可撤销记录 ID，最新在前。不是本机其他编辑器的历史。",
    parameters: Type.Object({}),
    execute(id) {
      return ctx.run(id, "查看文件历史", async () => {
        const data = await journal.history();
        return { data, detail: data.length + " 项变更" };
      });
    },
  })];
  if (ctx.access() === "read") return tools;

  tools.push(defineTool({
    name: "edit_file", label: "编辑文件", executionMode: "sequential",
    description: "在工作区文本中定点替换唯一一处原文。先 read_file，oldText 须逐字匹配且唯一；newText 可为空。展示新版本并请求确认。",
    parameters: Type.Object({ path, oldText: Type.String({ minLength: 1 }), newText: Type.String() }),
    execute(id, { path, oldText, newText }) {
      return ctx.run(id, "编辑文件", async () => {
        const data = await journal.writeText(path, { oldText, newText },
          (target, preview) => confirm("将文件改为以下内容？", target + "\n\n" + preview));
        return { data, detail: data.path, effect };
      });
    },
  }), defineTool({
    name: "create_directory", label: "新建文件夹", executionMode: "sequential",
    description: "在工作区已有目录下新建一级文件夹。",
    parameters: Type.Object({ path }),
    execute(id, { path }) {
      return ctx.run(id, "新建文件夹", async () => {
        const data = await journal.makeDirectory(path);
        return { data, detail: data.path, effect };
      });
    },
  }), defineTool({
    name: "move_file", label: "移动文件", executionMode: "sequential",
    description: "在工作区内移动或重命名单个文件，目标需含文件名，保留扩展名，不覆盖。须确认。",
    parameters: Type.Object({ path, destination: path }),
    execute(id, { path, destination }) {
      return ctx.run(id, "移动文件", async () => {
        const data = await journal.moveOrDelete(path, { type: "move", destination },
          (from, to) => confirm("移动文件？", from + "\n→ " + to));
        return { data, detail: data.path + " → " + destination, effect };
      });
    },
  }), defineTool({
    name: "delete_file", label: "回收文件", executionMode: "sequential",
    description: "经用户确认后，从工作区回收单个文件，保留本地副本供撤销。不删除目录。",
    parameters: Type.Object({ path }),
    execute(id, { path }) {
      return ctx.run(id, "回收文件", async () => {
        const data = await journal.moveOrDelete(path, { type: "delete" },
          from => confirm("回收此文件？可从文件历史撤销。", from));
        return { data, detail: data.path, effect };
      });
    },
  }), defineTool({
    name: "undo_file", label: "撤销文件变更", executionMode: "sequential",
    description: "按 file_history 中的 ID 撤销一项工作区变更。需用户确认，不覆盖后续修改。",
    parameters: Type.Object({ id: Type.String({ minLength: 1 }) }),
    execute(callId, { id }) {
      return ctx.run(callId, "撤销文件变更", async () => {
        writable();
        const revision = (await journal.history()).find(item => item.id === id && !item.undone);
        if (!revision) throw new Error("本工作区没有这项可撤销的变更。");
        await confirm("撤销这项变更？", revision.label + "\n" + revision.path);
        await journal.undo(id);
        return { data: { ...revision, undone: true }, detail: revision.path, effect };
      });
    },
  }));
  return tools;
}
