import type { WebContents } from "electron";
import type { Turn, TurnEvent, WorkbenchHost } from "../contracts/v0.ts";
import type { DesktopHost } from "../runtime/index.ts";

// contextBridge can proxy methods, but not the Symbol.asyncIterator key.
export type WindowBridge = Omit<WorkbenchHost, "run"> & {
  recent(): Promise<ReturnType<DesktopHost["recent"]>>;
  run(turn: Turn): AsyncIterator<TurnEvent>;
};

export function bindHost(contents: WebContents, url: string, host: DesktopHost, resetLearningData: () => Promise<void>, voice: NonNullable<WorkbenchHost["voice"]>) {
  let pending=0;
  function handle<Args extends unknown[]>(name: string, handler: (...args: Args) => unknown) {
    contents.ipc.handle(name, async (event, ...args: Args) => {
      if (event.senderFrame !== contents.mainFrame || contents.mainFrame.url !== url) {
        throw new Error("只允许本地工作台调用宿主。");
      }
      if (name === "resetLearningData" && (pending || streams.size)) {
        throw new Error("请等当前操作完成后再清空。");
      }
      pending++;
      try { return await handler(...args); }
      finally { pending--; }
    });
  }
  handle("voice:settings", voice.settings);
  handle("voice:save", voice.save);
  handle("voice:next", voice.next);
  handle("voice:stop", voice.stop);
  handle("agentWorkspace", host.agentWorkspace.bind(host));
  handle("changeAgentWorkspace", host.changeAgentWorkspace.bind(host));
  handle("recent", host.recent.bind(host));
  handle("open", host.open.bind(host));
  handle("setAccess", host.setAccess.bind(host));
  handle("cancel", host.cancel.bind(host));
  handle("decide", host.decide.bind(host));
  handle("pickSource", host.pickSource.bind(host));
  handle("listSources", host.listSources.bind(host));
  handle("getModelInfo", host.getModelInfo.bind(host));
  handle("assess", host.assess.bind(host));
  handle("readPage", host.readPage.bind(host));
  handle("listConversations", host.listConversations.bind(host));
  handle("changeConversation", host.changeConversation.bind(host));
  handle("openReference", host.openReference.bind(host));
  handle("resetLearningData", resetLearningData);
  handle("listSpaces", host.listSpaces.bind(host));
  handle("changeSpace", host.changeSpace.bind(host));
  handle("saveWorkspace", host.saveWorkspace.bind(host));
  handle("loadWorkspace", host.loadWorkspace.bind(host));
  handle("getDiscussion", host.getDiscussion.bind(host));
  handle("correctDiscussion", host.correctDiscussion.bind(host));
  handle("getModelSettings", host.getModelSettings.bind(host));
  handle("saveModelSettings", host.saveModelSettings.bind(host));
  handle("findInSource", host.findInSource.bind(host));
  handle("revokeSource", host.revokeSource.bind(host));
  handle("memory", host.memory.bind(host));
  handle("updateMemory", host.updateMemory.bind(host));
  handle("setExitPolicy", host.setExitPolicy.bind(host));
  handle("research", host.research.bind(host));
  handle("saveQuestion", host.saveQuestion.bind(host));
  handle("startResearch", host.startResearch.bind(host));
  handle("controlResearch", host.controlResearch.bind(host));
  handle("route", host.route.bind(host));
  handle("changeRoute", host.changeRoute.bind(host));
  handle("coaching", host.coaching.bind(host));
  handle("abilities", host.abilities.bind(host));
  handle("library", host.library.bind(host));
  handle("importSources", host.importSources.bind(host));
  handle("ocrPage", host.ocrPage.bind(host));
  handle("pageView", host.pageView.bind(host));
  handle("selectRegion", host.selectRegion.bind(host));
  handle("searchSources", host.searchSources.bind(host));
  handle("paperCard", host.paperCard.bind(host));

  // Pull one event at a time. An IPC request is not a turn ID: repeated
  // submissions must go through the host's own de-duplication.
  const streams = new Map<number, AsyncIterator<TurnEvent>>();
  let serial = 0;
  handle("run", (turn: Turn) => {
    const id = ++serial;
    streams.set(id, host.run(turn)[Symbol.asyncIterator]());
    return id;
  });
  handle("next", async (id: number) => {
    const stream = streams.get(id);
    if (!stream) return { done: true };
    try {
      const result = await stream.next();
      if (result.done) streams.delete(id);
      return result;
    } catch (error) {
      streams.delete(id);
      throw error;
    }
  });
  handle("release", async (id: number) => {
    const stream = streams.get(id);
    streams.delete(id);
    await stream?.return?.();
    return { done: true };
  });
}
