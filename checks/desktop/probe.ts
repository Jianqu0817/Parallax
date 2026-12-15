import type { WorkbenchHost } from "../../contracts/v0.ts";
import { pageText, turn } from "../../contracts/examples.ts";

async function exercise(host: WorkbenchHost) {
  if ("process" in window || "require" in window || "ipcRenderer" in window) throw Error("Node 可见");
  const scope = { kind: "free" } as const;
  const saved = localStorage.getItem("conversation");
  const { conversationId, history, access } = await host.open(scope, saved ?? undefined);
  const model = await host.getModelInfo?.();
  if (model?.currentModelId !== "parallax-test" || Object.keys(model).length !== 2) throw Error("模型简报异常");
  const settings=await host.getModelSettings!();
  if("apiKey" in settings || "encryptedKey" in settings) throw Error("模型设置回显凭据");
  if (saved) {
    if(!settings.hasKey) throw Error("本机加密凭据未恢复");
    const state=await host.loadWorkspace?.(conversationId);
    if(state?.draftText!=="关窗前最后一笔" || state.currentPage!==3) throw Error("退出未等待手稿保存");
    const sources = await host.listSources?.(conversationId);
    if (sources?.length !== 1 || sources[0].pages !== 3) throw Error("资料目录没有恢复");
    if (access !== "read" || history.length !== 1 || history[0].events.at(-1)?.type !== "end") {
      throw Error("没有恢复原会话");
    }
    return "restored";
  }
  if (await host.pickSource(conversationId) !== null) throw Error("取消选取产生了绑定");
  const source = await host.pickSource(conversationId);
  if (!source || source.pages !== 3 || "path" in source) throw Error("资料绑定异常");
  const page = await host.readPage(source.resourceId, source.revision, 3);
  if (page !== pageText) throw Error("第 3 页不一致");
  await host.setAccess(conversationId, "read");
  const question = { ...turn, conversationId, text: "你好", selection: undefined };
  let answer = "";
  let seq = 0;
  let completed = false;
  for await (const event of host.run(question)) {
    if (event.seq !== ++seq || completed) throw Error("回合事件顺序不正确");
    if (event.type === "delta") answer += event.text;
    if (event.type === "end") {
      if (event.status !== "completed") throw Error(event.reason);
      completed = true;
    }
  }
  if (!completed || answer !== "你好，我是小Z。") throw Error("回环应答不符");
  localStorage.setItem("conversation", conversationId);
  await host.saveModelSettings!({...settings,apiKey:crypto.randomUUID()});
  host.onBeforeClose?.(async()=>{
    await host.saveWorkspace!(conversationId,{draftText:"关窗前最后一笔",currentPage:3,source});
  });
  return "answered";
}

export function mountWorkbench(_root: HTMLElement, host: WorkbenchHost) {
  exercise(host).then(
    state => { document.title = "probe:" + state; },
    error => { document.title = "probe:error:" + error.message; },
  );
  return () => {};
}
