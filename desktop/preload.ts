import { contextBridge, ipcRenderer } from "electron";
import type { WindowBridge } from "./bridge.ts";

const flushers=new Set<()=>Promise<void>>();
ipcRenderer.on("workspace:flush",async()=>{
  try {
    for(const flush of flushers) await flush();
    ipcRenderer.send("workspace:flushed",true);
  } catch {
    ipcRenderer.send("workspace:flushed",false);
  }
});

const bridge: WindowBridge = {
  onAgentChange(listen){
    const update=(_event:Electron.IpcRendererEvent,id:string)=>listen(id);
    ipcRenderer.on("workspace:changed",update);
    return ()=>{ipcRenderer.removeListener("workspace:changed",update);};
  },
  onBeforeClose(flush){
    flushers.add(flush);
    return ()=>{flushers.delete(flush);};
  },
  voice: {
    settings: () => ipcRenderer.invoke("voice:settings"),
    save: input => ipcRenderer.invoke("voice:save", input),
    next: (id, text) => ipcRenderer.invoke("voice:next", id, text),
    stop: id => ipcRenderer.invoke("voice:stop", id),
  },
  agentWorkspace: id => ipcRenderer.invoke("agentWorkspace", id),
  changeAgentWorkspace: (id, action) => ipcRenderer.invoke("changeAgentWorkspace", id, action),
  recent: () => ipcRenderer.invoke("recent"),
  open: (scope, id) => ipcRenderer.invoke("open", scope, id),
  setAccess: (id, access) => ipcRenderer.invoke("setAccess", id, access),
  cancel: id => ipcRenderer.invoke("cancel", id),
  decide: (id, allow) => ipcRenderer.invoke("decide", id, allow),
  pickSource: id => ipcRenderer.invoke("pickSource", id),
  listSources: id => ipcRenderer.invoke("listSources", id),
  getModelInfo: () => ipcRenderer.invoke("getModelInfo"),
  assess: request => ipcRenderer.invoke("assess", request),
  readPage: (id, revision, page) => ipcRenderer.invoke("readPage", id, revision, page),
  listConversations: () => ipcRenderer.invoke("listConversations"),
  changeConversation: edit => ipcRenderer.invoke("changeConversation", edit),
  openReference: (turnId,url) => ipcRenderer.invoke("openReference",turnId,url),
  resetLearningData: () => ipcRenderer.invoke("resetLearningData"),
  listSpaces: (...args) => ipcRenderer.invoke("listSpaces", ...args),
  changeSpace: (...args) => ipcRenderer.invoke("changeSpace", ...args),
  saveWorkspace: (...args) => ipcRenderer.invoke("saveWorkspace", ...args),
  loadWorkspace: (...args) => ipcRenderer.invoke("loadWorkspace", ...args),
  getDiscussion: (...args) => ipcRenderer.invoke("getDiscussion", ...args),
  correctDiscussion: (...args) => ipcRenderer.invoke("correctDiscussion", ...args),
  getModelSettings: (...args) => ipcRenderer.invoke("getModelSettings", ...args),
  saveModelSettings: (...args) => ipcRenderer.invoke("saveModelSettings", ...args),
  findInSource: (...args) => ipcRenderer.invoke("findInSource", ...args),
  revokeSource: (...args) => ipcRenderer.invoke("revokeSource", ...args),
  memory: (...args) => ipcRenderer.invoke("memory", ...args),
  updateMemory: (...args) => ipcRenderer.invoke("updateMemory", ...args),
  setExitPolicy: (...args) => ipcRenderer.invoke("setExitPolicy", ...args),
  research: (...args) => ipcRenderer.invoke("research", ...args),
  saveQuestion: (...args) => ipcRenderer.invoke("saveQuestion", ...args),
  startResearch: (...args) => ipcRenderer.invoke("startResearch", ...args),
  controlResearch: (...args) => ipcRenderer.invoke("controlResearch", ...args),
  route: (...args) => ipcRenderer.invoke("route", ...args),
  changeRoute: (...args) => ipcRenderer.invoke("changeRoute", ...args),
  coaching: (...args) => ipcRenderer.invoke("coaching", ...args),
  abilities: (...args) => ipcRenderer.invoke("abilities", ...args),
  library: (...args) => ipcRenderer.invoke("library", ...args),
  importSources: (...args) => ipcRenderer.invoke("importSources", ...args),
  ocrPage: (...args) => ipcRenderer.invoke("ocrPage", ...args),
  pageView: (...args) => ipcRenderer.invoke("pageView", ...args),
  selectRegion: (...args) => ipcRenderer.invoke("selectRegion", ...args),
  searchSources: (...args) => ipcRenderer.invoke("searchSources", ...args),
  paperCard: (...args) => ipcRenderer.invoke("paperCard", ...args),
  run(turn) {
    const id = ipcRenderer.invoke("run", turn);
    return {
      next: async () => ipcRenderer.invoke("next", await id),
      return: async () => ipcRenderer.invoke("release", await id),
    };
  },
};

contextBridge.exposeInMainWorld("parallax", bridge);
