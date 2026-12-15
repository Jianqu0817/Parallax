import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import electron from "electron";
import { startEndpoint } from "./endpoint.mjs";
import { demoReply } from "./demo-reply.mjs";
import { pageText } from "../contracts/examples.ts";
import { buildApp, buildRenderer } from "../desktop/build.mjs";

const integrated = process.argv.includes("--workbench");
const packaged = integrated || process.argv.includes("--packaged");
const root = resolve(import.meta.dirname, "..");
const version = process.argv.includes("--rc2") ? (process.argv.includes("--second")?"v1.0.0-rc2.2":"v1.0.0-rc2") :
  process.argv.includes("--release") ? "v" + JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version : process.argv.find(arg => /^--version=v0\.[1-5]$/.test(arg))?.split("=")[1];

test(integrated ? "桌面工作台：阅读、选段、引用、白板、辨析、返回原页和沉浸课堂" :
  "Electron：受限 IPC、选取及静读、Pi 回环、退出重开不重放", async t => {
  const temp = mkdtempSync(join(tmpdir(), "parallax-desktop-"));
  const data = join(temp, "data");
  mkdirSync(data);
  t.after(() => rmSync(temp, { recursive: true, maxRetries: 3 }));
  const workbench = join(import.meta.dirname, "desktop", "probe.ts");
  let app;
  if (packaged) {
    cpSync(join(root, "dist", version ?? "Parallax"), temp, { recursive: true });
    app = join(temp, "resources", "app");
    if (process.argv.includes("--release") || process.argv.includes("--rc2")) {
      assert.equal(JSON.parse(readFileSync(join(app, "package.json"), "utf8")).version, version.slice(1));
      assert.ok(readFileSync(join(app, "renderer", "index.html"), "utf8").includes(version.slice(1)));
    }
    if (!integrated) await buildRenderer(join(app, "renderer"), workbench);
  } else {
    app = mkdtempSync(join(root, "desktop", "build-"));
    t.after(() => rmSync(app, { recursive: true, maxRetries: 3 }));
    await buildApp(app, { workbench });
  }
  renameSync(join(app, "main.mjs"), join(app, "startup.mjs"));
  const observer = integrated ? "workbench.mjs" : "observer.mjs";
  cpSync(join(import.meta.dirname, "desktop", observer), join(app, "main.mjs"));
  let evidence;
  if (integrated) {
    mkdirSync(join(root, "artifacts"), { recursive: true });
    evidence = mkdtempSync(join(root, "artifacts", "workbench-"));
    console.log("桌面截图（合成输入、回环端点）", evidence);
  }
  const endpoint = await startEndpoint(integrated ? demoReply : ({ count, tool, text, end }) => {
    if (packaged && count === 1) {
      tool("math_check", { operation: "solve", expression: "x^2-5*x+6=0" });
      return;
    }
    text("你好，");
    text("我是小Z。");
    end();
  });
  t.after(() => endpoint.close());
  const config = { baseUrl: endpoint.baseUrl, model: "parallax-test" };
  writeFileSync(join(data, "model.json"), JSON.stringify(config));
  writeFileSync(join(data, "合成资料.md"), "第一页\f第二页\f" + pageText);

  for (const state of [integrated ? "workbench" : "answered", "restored"]) {
    const executable = packaged ? join(temp, "Parallax.exe") : electron;
    const { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE } = process.env;
    const { stderr } = await promisify(execFile)(executable, packaged ? [] : [app], {
      cwd: temp, timeout: integrated ? 90000 : 30000, windowsHide: true,
      env: { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE, PARALLAX_DATA_DIR: data,
        PARALLAX_EVIDENCE: evidence },
    });
    if (stderr) console.log(stderr);
    assert.equal(readFileSync(join(data, "status"), "utf8"), "probe:" + state);
    assert.equal(endpoint.requests.length, integrated ? 3 : packaged ? 2 : 1);
  }
  if (integrated) {
    assert.match(endpoint.requests[0].messages[0].content, /直接回答当前问题/);
    assert.match(JSON.stringify(endpoint.requests[2].messages), /保留学生原话和量词/);
    assert.match(JSON.stringify(endpoint.requests[0].messages.at(-1)), /表 3 的服务时间不含排队等待/);
    assert.match(JSON.stringify(endpoint.requests[2].messages.at(-1)), /只要服务时间缩短/);
    if(process.argv.includes("--rc2") || process.argv.includes("--release")){
      const rc2=JSON.parse(readFileSync(join(evidence,"rc2-state.json"),"utf8"));
      console.log("RC2 关窗、恢复和窄窗：",rc2);
      assert.deepEqual(rc2.afterRestart,{page:true,draft:true,help:true,note:true,revision:true});
      assert.ok(rc2.sendVisibleWithSelection,"带选段时需要鼠标可见的发送按钮");
    }
  } else if (packaged) assert.match(JSON.stringify(endpoint.requests[1].messages.at(-1)), /\{2, 3\}/);
});
