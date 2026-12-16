import { app, shell, BrowserWindow, dialog, Menu, net, Notification, protocol, session, safeStorage, Tray } from "electron";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { release } from "node:os";
import { pathToFileURL } from "node:url";
import type { ExitPolicy } from "../contracts/v0.ts";
import type { createHost } from "../runtime/index.ts";
import { createVoice } from "./voice.ts";
import { bindHost } from "./bridge.ts";
import { archiveLearningData, recoverInterruptedReset } from "./reset.ts";

type Host = Awaited<ReturnType<typeof createHost>>;
interface HostModule {
  createHost: typeof createHost;
}

const origin = "parallax://app/";
const page = origin + "index.html";
const version = app.getVersion();
const preview = /-(?:beta|rc)\./.test(version);
// 1.3 continues the former 2.0 beta series without moving the user's preview data.
const previewName = version.startsWith("1.3.") || version.startsWith("2.")
  ? "Parallax-v2-Preview" : "Parallax-Preview";
const dataDir = resolve(process.env.PARALLAX_DATA_DIR || join(process.env.LOCALAPPDATA!, preview ? previewName : "Parallax"));
const profile = join(dataDir, "browser");
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
app.setPath("sessionData", profile);
// A disposable QA executable must never take over the installed shortcut.
const appId = process.env.PARALLAX_DATA_DIR ? "Parallax.Isolated" : preview ? previewName : "Parallax.Desktop";
app.setAppUserModelId(appId);
protocol.registerSchemesAsPrivileged([{
  scheme: "parallax",
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

function registerAssets() {
  // Look up only build outputs. Never join a URL supplied by a page to a local path.
  const root = join(app.getAppPath(), "renderer");
  const files = new Map<string, string>();
  for (const entry of readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const url = new URL(path.slice(root.length + 1).replaceAll("\\", "/"), origin);
    files.set(url.href, pathToFileURL(path).href);
  }
  protocol.handle("parallax", request => {
    const url = new URL(request.url);
    url.search = "";
    const file = files.get(url.href);
    return file ? net.fetch(file) : new Response(null, { status: 404 });
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on("will-download", event => event.preventDefault());
}

async function pickFile(window: BrowserWindow) {
  const result = await dialog.showOpenDialog(window, {
    title: "选择阅读资料",
    properties: ["openFile", "dontAddToRecent"],
    filters: [{ name: "PDF、纯文本或 Markdown", extensions: ["pdf", "txt", "md"] }],
  });
  return result.canceled ? null : result.filePaths[0];
}

let window: BrowserWindow | undefined;
let host: Host | undefined;
let shutdown: Promise<void> | undefined;
let resetting = false;
let tray: Tray | undefined;
let flushBeforeQuit: (()=>Promise<boolean>) | undefined;

function restoreWindow() {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  tray?.destroy();
  tray = undefined;
}

async function start() {
  await app.whenReady();
  Menu.setApplicationMenu(null);
  registerAssets();
  await openWorkbench();
}

async function resetLearningData() {
  if (!host || !window || !flushBeforeQuit || shutdown || resetting) throw new Error("工作台正在关闭。");
  if (host.running()) throw new Error("请先暂停正在运行的研究任务，再清空学习记录。");
  resetting = true;
  if (!await flushBeforeQuit()) {
    resetting = false;
    window.setEnabled(true);
    throw new Error("手稿或进度未能保存，已取消清空。请检查磁盘空间和写入权限。");
  }
  // Disconnect the old renderer before closing its host. In particular, a
  // delayed workspace save must never reach the new, empty database.
  flushBeforeQuit = undefined;
  window.destroy();
  try {
    await host.close();
    host = undefined;
    try {
      archiveLearningData(dataDir);
    } catch {
      dialog.showErrorBox("未能清空学习记录", "请关闭占用学习记录的文件，并检查目录写入权限。正在尝试恢复原工作区。");
    }
    await openWorkbench();
  } catch {
    dialog.showErrorBox("工作区未能重新打开", "请退出后重试。请保留数据目录、学习记录备份和 .parallax-reset-in-progress 暂存目录。");
    app.exit(1);
  } finally {
    resetting = false;
  }
}

async function openWorkbench() {
  recoverInterruptedReset(dataDir);
  const entry = "./host.mjs";
  const { createHost }: HostModule = await import(entry);
  const renderer=join(app.getAppPath(),"renderer");
  const icon=join(renderer,"brand","parallax.ico");
  const mica=process.platform==="win32" && Number(release().split(".")[2])>=22621;
  const workbench = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 580,
    show:false,backgroundColor:mica?"#00000000":"#FCFBF9",backgroundMaterial:mica?"mica":"none",
    icon:existsSync(icon)?icon:undefined,
    webPreferences: {
      preload: join(app.getAppPath(), "preload.cjs"),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      devTools: false, spellcheck: false,
    },
  });
  // Installed builds get their taskbar identity from the matching NSIS shortcuts.
  // A portable copy has no shortcut, so give Windows the same launch target and icon.
  if (process.platform === "win32" && app.isPackaged &&
      !existsSync(join(dirname(process.execPath), ".parallax-install"))) {
    workbench.setAppDetails({
      appId,
      appIconPath: process.execPath,
      appIconIndex: 0,
      relaunchCommand: `"${process.execPath}"`,
      relaunchDisplayName: "Parallax · 视差",
    });
  }
  window = workbench;
  const contents = workbench.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-frame-navigate", event => event.preventDefault());
  let pendingFlush:((saved:boolean)=>void)|undefined;
  contents.ipc.on("workspace:flushed",(event,saved)=>{
    if(event.senderFrame!==contents.mainFrame || contents.mainFrame.url!==page) return;
    pendingFlush?.(saved===true);
    pendingFlush=undefined;
  });
  flushBeforeQuit=async()=>{
    if(contents.isDestroyed() || contents.getURL()!==page) return true;
    workbench.setEnabled(false);
    return new Promise<boolean>(resolve=>{
      pendingFlush=resolve;
      contents.send("workspace:flush");
    });
  };
  contents.on("render-process-gone", () => {
    flushBeforeQuit=undefined;
    pendingFlush?.(true);
    app.quit();
  });
  let policy: ExitPolicy = "ask";
  host = await createHost({ dataDir, openExternal: url => shell.openExternal(url), pickFile: () => pickFile(workbench),
    setExitPolicy(next) { policy=next; },
    onAgentChange(id) {
      if (!contents.isDestroyed() && contents.getURL()===page) contents.send("workspace:changed",id);
    },
    async pickWorkspace() {
      const result = await dialog.showOpenDialog(workbench,{
        title:"绑定工作区 · 允许在此目录持续读取并按需新建文件",
        properties:["openDirectory","dontAddToRecent"],
      });
      return result.canceled ? null : result.filePaths[0];
    },
    async pickDirectory(mode) {
      const result = await dialog.showOpenDialog(workbench,{
        title:mode==="export"?"选择导出记忆的位置":"选择包含 Parallax-memory.json 的目录",
        properties:["openDirectory","dontAddToRecent"],
      });
      return result.canceled ? null : result.filePaths[0];
    },
    notify(body) {
      if (!workbench.isFocused() && Notification.isSupported()) {
        const note = new Notification({ title:"视差 · 受托研究", body, silent:true });
        note.on("click",restoreWindow);
        note.show();
      }
    },
    async pickPaths(mode) {
      const directory = mode==="directory";
      const result = await dialog.showOpenDialog(workbench, {
        title: directory ? "授权只读资料目录（含子目录）" : "选择多份学习资料",
        properties: directory ? ["openDirectory","dontAddToRecent"] : ["openFile","multiSelections","dontAddToRecent"],
        filters: directory ? [] : [{name:"资料",extensions:["pdf","txt","md"]}],
      });
      return result.canceled ? [] : result.filePaths;
    },
  });
  workbench.on("close",event=>{
    if(!host) return;
    event.preventDefault();
    if(shutdown || resetting) return;
    if(!host.running()) return app.quit();
    const choice = policy==="continue" ? 0 : policy==="pause_on_exit" ? 1 : dialog.showMessageBoxSync(workbench,{
      type:"question", title:"视差", message:"还有研究任务正在运行。",
      buttons:["继续在后台运行","保存进度并退出","留在工作台"],cancelId:2,
    });
    if(choice===1) return app.quit();
    if(choice===0){
      tray = new Tray(existsSync(icon) ? icon : process.execPath);
      tray.setToolTip("视差 · 后台研究");
      tray.setContextMenu(Menu.buildFromTemplate([
        {label:"打开工作台",click:restoreWindow},
        {label:"保存进度并退出",click:()=>app.quit()},
      ]));
      tray.on("click",restoreWindow);
      workbench.hide();
    }
  });
  const speech = createVoice(dataDir, safeStorage);
  contents.on("destroyed", speech.stop);
  contents.on("render-process-gone", speech.stop);
  bindHost(contents, page, host, resetLearningData, speech.voice);
  const firstPaint=new Promise<void>(resolve=>workbench.once("ready-to-show",()=>resolve()));
  await Promise.all([workbench.loadURL(page),firstPaint]);
  if(mica && !workbench.isDestroyed()){
    // Only the chrome exposes the system backdrop; the reading surface stays opaque.
    await contents.insertCSS(`
      @media (prefers-reduced-transparency: no-preference) and (forced-colors: none) {
        html,body,#root { background:transparent !important }
        .px-shell {background-color:color-mix(in srgb,var(--color-canvas) 56%,transparent) !important}
      }`);
  }
  if(!shutdown && !workbench.isDestroyed()) workbench.show();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", restoreWindow);
  app.on("window-all-closed", () => { if (!resetting) app.quit(); });
  app.on("before-quit", event => {
    if (resetting) return event.preventDefault();
    if (!host) return;
    event.preventDefault();
    shutdown ??= (async()=>{
      if(flushBeforeQuit && !await flushBeforeQuit()){
        shutdown=undefined;
        window?.setEnabled(true);
        restoreWindow();
        dialog.showErrorBox("Parallax · 视差","手稿或进度未能保存，已取消退出。请检查磁盘空间和写入权限后重试。");
        return;
      }
      await host!.close();
      host = undefined;
      app.quit();
    })().catch(() => {
      dialog.showErrorBox("Parallax · 视差", "保存工作区时出错，请重新打开并检查最近一轮对话。");
      app.exit(1);
    });
  });
  start().catch(error => {
    console.error("Parallax startup:", error.code ?? error.name);
    dialog.showErrorBox("Parallax · 视差", "桌面启动失败。请检查应用目录是否完整、数据目录是否可写。");
    app.quit();
  });
}
