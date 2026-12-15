import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import electron from "electron";
import { _electron } from "../web/node_modules/playwright-core/index.mjs";
import { startEndpoint } from "../checks/endpoint.mjs";
import { buildApp } from "./build.mjs";

const root = resolve(import.meta.dirname, "..");
const packaged = process.argv.includes("--release");
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const evidence = join(root, "artifacts", "reset-learning", packaged ? "v" + version : "source");
await mkdir(evidence, { recursive: true });
const appDir = await mkdtemp(join(evidence, "app-"));
const temp = await mkdtemp(join(tmpdir(), "parallax-reset-electron-"));
const data = join(temp, "workspace");
const original = join(temp, "原件.md");
const endpoint = await startEndpoint();
let app;
let page;
const button = name => page.getByRole("button", { name, exact: true });
const screenshot = name => page.screenshot({ path: join(evidence, name + ".png") });

async function ready(window) {
  page = window;
  page.setDefaultTimeout(15000);
  await page.locator(".px-composer textarea").waitFor();
  await page.locator(".px-brand-splash").waitFor({ state: "hidden" });
}

async function launch() {
  const { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE } = process.env;
  app = await _electron.launch({
    executablePath: packaged ? join(root, "dist", "v" + version, "Parallax.exe") : electron,
    args: packaged ? [] : [appDir],
    env: { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE, PARALLAX_DATA_DIR: data },
  });
  await ready(await app.firstWindow());
}

async function openReset() {
  await button("设置").click();
  await button("学习数据").click();
  await button("清空学习记录").click();
}

async function assertFresh() {
  const state = await page.evaluate(async () => ({
    recent: await window.parallax.recent(),
    spaces: await window.parallax.listSpaces(),
    model: await window.parallax.getModelInfo(),
  }));
  assert.deepEqual(state.spaces, []);
  assert.deepEqual(state.recent, []);
  assert.equal(state.model.currentModelId, "reset-loopback");
  assert.equal(await page.locator(".px-composer textarea").inputValue(), "");
}

try {
  if (!packaged) await buildApp(appDir, { workbench: join(root, "web", "src", "mount.tsx") });
  await writeFile(original, "合成资料原文");
  await launch();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, original);
  const old = await page.evaluate(async ({ baseUrl, apiKey }) => {
    const host = window.parallax;
    await host.saveModelSettings({ model: "reset-loopback", api: "openai-completions", baseUrl, apiKey });
    const space = await host.changeSpace({ type: "create", kind: "project", name: "合成项目" });
    const { conversationId } = await host.open({ kind: "project", id: space.id });
    await host.pickSource(conversationId);
    await host.saveWorkspace(conversationId, { draftText: "仅供恢复验证" });
    return conversationId;
  }, { baseUrl: endpoint.baseUrl, apiKey: randomUUID() });
  const model = await readFile(join(data, "model.json"), "utf8");
  assert.ok(JSON.parse(model).encryptedKey);
  await page.locator(".px-composer textarea").fill("未发送的手稿");
  await openReset();
  const field = page.getByLabel("请输入「清空」确认");
  await field.fill("不要清空");
  assert.ok(await button("备份并清空").isDisabled());
  await button("取消").click();
  await field.waitFor({ state: "hidden" });
  await button("关闭设置").click();
  assert.equal(await page.evaluate(async () => (await window.parallax.listSpaces()).length), 1);
  await openReset();
  await field.fill("清空");
  await screenshot("confirm");
  const next = app.waitForEvent("window", { timeout: 15000 });
  await button("备份并清空").click();
  await ready(await next);
  await assertFresh();
  await screenshot("fresh");
  assert.equal(await readFile(original, "utf8"), "合成资料原文");
  assert.ok(await readFile(join(data, "model.json"), "utf8") === model);
  const backups = join(data, "学习记录备份");
  const archives = await readdir(backups);
  assert.equal(archives.length, 1);
  const archive = join(backups, archives[0]);
  assert.ok((await readdir(join(archive, "sources"))).length > 0);
  await app.close();
  app = undefined;
  await launch();
  await assertFresh();
  await page.locator(".px-composer textarea").fill("重开后的首次提问");
  await button("发送").click();
  await page.locator('.px-msg-ai[data-turn-status="completed"]').waitFor();
  assert.equal(endpoint.requests.length, 1);
  assert.ok(!JSON.stringify(endpoint.requests).includes("仅供恢复验证"));
  const { createHost } = await import("../runtime/index.ts");
  const restored = await createHost({ dataDir: archive, pickFile: async () => null });
  try {
    assert.equal((await restored.loadWorkspace(old)).draftText, "仅供恢复验证");
    assert.equal((await restored.listSources(old)).length, 1);
    assert.ok(restored.recent().some(item => item.preview === "未发送的手稿"));
  } finally {
    await restored.close();
  }
  console.log("PASS: cancel, reset, reopen, encrypted model + loopback, source, backup recovery", evidence);
} finally {
  await app?.close();
  await endpoint.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  await rm(appDir, { recursive: true, force: true, maxRetries: 3 });
}
