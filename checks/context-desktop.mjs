import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import electron from "electron";
import { _electron } from "../web/node_modules/playwright-core/index.mjs";
import { buildApp } from "../desktop/build.mjs";
import { startEndpoint } from "./endpoint.mjs";

const root = resolve(import.meta.dirname, "..");
const packaged = process.argv.includes("--release");
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const out = join(root, "artifacts", "context1m", packaged ? "desktop-v" + version : "desktop");
const appDir = join(out, "app");
await mkdir(out, { recursive: true });
if (!packaged) await buildApp(appDir, { workbench: join(root, "web", "src", "mount.tsx") });
const data = await mkdtemp(join(tmpdir(), "px-study-desktop-"));
const modelFile = join(data, "model.json");
const model = "GLM-5.3-Flash";
const correction = "我已比过执行顺序。接下来只核对准入条件，不要替我完成证明。";
const questions = [
  "调度预测更准，按时交付就一定更多吗？先给我一个线索。",
  "请接着我已经做完的那一步往下问。",
  "换个话题，解释一下平均数和中位数的区别。",
];
const replies = [
  "把两次的执行顺序并排列出来。",
  "固定到达次序以后，准入阈值是否发生了变化？",
  "平均数用总和除以个数，中位数取排序后的中间位置。",
];
// Test the IPC, Pi and actual outgoing HTTP request. Responses and usage
// below are synthetic; they are not a model quality or token-count benchmark.
const endpoint = await startEndpoint(({ text, response, end, count }) => {
  text(replies[count - 1] ?? "意外的额外调用");
  // On 1M, cross the old 500K window without triggering a premature handover.
  const input = count === 2 ? 600_000 : 1200 + count;
  const output = 30 + count;
  response.write("data: " + JSON.stringify({
    id: "chatcmpl-" + count, object: "chat.completion.chunk", model, choices: [],
    usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output },
  }) + "\n\n");
  end();
});
const result = {
  passed: false, fixture: "Electron + Pi + local Chat Completions, synthetic responses and usage",
  launches: 0, steps: [], requests: [], pageErrors: [],
};
let app;
let page;
const button = name => page.getByRole("button", { name, exact: true });
const screenshot = name => page.screenshot({ path: join(out, name + ".png") });

async function launch() {
  if (app) await app.close();
  const { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE } = process.env;
  app = await _electron.launch({
    executablePath: packaged ? join(root, "dist", "v" + version, "Parallax.exe") : electron,
    args: packaged ? [] : [appDir],
    env: { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE, PARALLAX_DATA_DIR: data },
  });
  result.launches++;
  page = await app.firstWindow();
  page.on("pageerror", error => result.pageErrors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.locator(".px-composer textarea").waitFor();
  await page.locator(".px-brand-splash").waitFor({ state: "hidden" });
  const skipIntro = page.getByRole('button', { name: '跳过引导', exact: true });
  if (await skipIntro.isVisible()) await skipIntro.click();
}

async function settings() {
  await button("设置").click();
  await button("模型配置").click();
  await page.locator(".px-profile-summary").waitFor();
  assert.equal(await page.getByLabel("接口地址").inputValue(), endpoint.baseUrl);
  assert.equal(await page.getByLabel("模型名称").inputValue(), model);
  return {
    contextWindow: Number(await page.getByLabel("上下文窗口", { exact: true }).inputValue()),
    maxTokens: Number(await page.getByLabel("单次输出上限").inputValue()),
    profileSelected: await page.locator('.px-profile-row button[aria-pressed="true"]').innerText(),
    label: await page.locator(".px-profile-summary").innerText(),
  };
}

async function ask(index) {
  await page.locator(".px-composer textarea").fill(questions[index]);
  await button("发送").click();
  const answer = page.locator(".px-msg-ai").nth(index);
  await page.waitForFunction(n => {
    const status = document.querySelectorAll(".px-msg-ai")[n]?.dataset.turnStatus;
    return ["completed", "cancelled", "failed"].includes(status);
  }, index);
  assert.equal(await answer.getAttribute("data-turn-status"), "completed", await answer.innerText());
  assert.ok((await answer.innerText()).includes(replies[index]));
  assert.equal(endpoint.requests.length, index + 1, "expected one outgoing request per send");
  const request = endpoint.requests[index];
  const content = JSON.stringify(request.messages);
  const row = {
    model: request.model, max_tokens: request.max_tokens, thinking: request.thinking ?? null,
    question: questions[index], reply: replies[index], correctionInRequest: content.includes(correction),
  };
  result.requests.push(row);
  assert.equal(request.model, model);
  assert.equal(request.max_tokens, 65536);
  assert.ok(content.includes(questions[index]));
  assert.equal(row.correctionInRequest, index === 1);
}

try {
  await writeFile(modelFile, JSON.stringify({
    model, baseUrl: endpoint.baseUrl, api: "openai-completions", useEnvironment: false,
    contextWindow: 65536, maxTokens: 8192,
  }));
  await launch();
  result.before = await settings();
  assert.equal(result.before.profileSelected, "自定义");
  assert.equal(result.before.maxTokens, 8192);
  assert.equal(result.before.contextWindow, 65536);
  await button("学习与研究 · 500K").click();
  await page.waitForFunction(() => {
    const pill = document.querySelector(".px-profile-row .selection-pill");
    return pill && Math.abs(pill.getBoundingClientRect().x - pill.parentElement.getBoundingClientRect().x) < 0.5;
  });
  await screenshot("01-apply");
  await button("保存配置").click();
  await page.getByRole("dialog", { name: "设置", exact: true }).waitFor({ state: "hidden" });
  const saved = JSON.parse(await readFile(modelFile, "utf8"));
  assert.equal(saved.baseUrl, endpoint.baseUrl);
  assert.equal(saved.contextProfile, "study-500k");
  assert.equal(saved.contextWindow, 500000);
  assert.equal(saved.maxTokens, 65536);
  result.steps.push("saved selected profile, endpoint unchanged");

  await launch();
  result.afterRestart = await settings();
  assert.equal(result.afterRestart.profileSelected, "学习与研究 · 500K");
  assert.equal(result.afterRestart.contextWindow, 500000);
  assert.equal(result.afterRestart.maxTokens, 65536);
  assert.match(result.afterRestart.label, /由服务端决定/);
  await screenshot("02-restart");
  await button("关闭设置").click();
  assert.equal(endpoint.requests.length, 0);
  result.steps.push("profile persisted across app restart; no chat on setup");

  await ask(0);
  await button("当前讨论").click();
  await page.getByText("高级详情", { exact: true }).click();
  result.discussion = await page.locator(".px-discussion__body").innerText();
  result.details = await page.locator(".px-discussion dl").innerText();
  assert.ok(result.discussion.includes(questions[0]) && result.discussion.includes(replies[0]));
  assert.match(result.details, /估算输入\s+[\d,]+ tokens/);
  assert.match(result.details, /上一轮实际生成上限\s+65,536 tokens/);
  assert.match(result.details, /实际输入\s+1,201 tokens/);
  assert.match(result.details, /实际输出\s+31 tokens/);
  assert.match(result.details, /停止原因\s+stop/);
  await page.getByLabel("我的纠正").fill(correction);
  await button("保存纠正").click();
  await page.getByText("已保存纠正", { exact: true }).waitFor();
  await screenshot("03-correction-and-usage");
  await button("关闭当前讨论").click();
  result.steps.push("discussion matches visible question and reply; usage matches fixture; correction saved");

  await settings();
  await button("学习与研究 · 1M").click();
  const windowField = page.getByLabel("上下文窗口", { exact: true });
  assert.equal(await windowField.inputValue(), "1000000");
  assert.equal(await windowField.isEditable(), false);
  assert.match(await page.locator(".px-profile-summary").innerText(), /当前生效：窗口 500,000[\s\S]*保存后改为 1,000,000[\s\S]*接口支持/);
  await button("取消").click();
  assert.equal((await settings()).profileSelected, "学习与研究 · 500K");
  await button("学习与研究 · 1M").click();
  await button("保存配置").click();
  await page.getByRole("dialog", { name: "设置", exact: true }).waitFor({ state: "hidden" });
  const expanded = JSON.parse(await readFile(modelFile, "utf8"));
  assert.equal(expanded.baseUrl, endpoint.baseUrl);
  assert.equal(expanded.contextProfile, "study-1m");
  assert.equal(expanded.contextWindow, 1000000);
  assert.equal(expanded.maxTokens, 65536);
  await launch();
  result.afterExpansion = await settings();
  assert.equal(result.afterExpansion.profileSelected, "学习与研究 · 1M");
  assert.equal(result.afterExpansion.contextWindow, 1000000);
  assert.equal(result.afterExpansion.maxTokens, 65536);
  assert.match(result.afterExpansion.label, /当前生效：窗口 1,000,000/);
  await screenshot("04-restart-1m");
  await page.getByLabel("模型名称").fill("other-model");
  assert.equal(await button("学习与研究 · 1M").count(), 0);
  assert.equal(await page.getByLabel("上下文窗口", { exact: true }).inputValue(), "");
  await button("取消").click();
  assert.equal(endpoint.requests.length, 1);
  result.steps.push("1M opt-in persisted only after saving; other models did not inherit the preset");
  await button("当前讨论").click();
  await page.getByLabel("我的纠正").waitFor();
  assert.equal(await page.getByLabel("我的纠正").inputValue(), correction);
  await button("关闭当前讨论").click();
  await ask(1);
  result.steps.push("saved correction survived restart and reached the next HTTP request");
  await button("当前讨论").click();
  await page.getByLabel("我的纠正").fill("");
  await button("清除纠正").click();
  await page.getByText("已清除纠正", { exact: true }).waitFor();
  await screenshot("05-clear");
  await button("关闭当前讨论").click();
  await ask(2);
  await screenshot("06-follow-up");
  result.steps.push("cleared correction absent from all messages in the next HTTP request");
  await button("当前讨论").click();
  await page.getByText("高级详情", { exact: true }).click();
  result.expandedDetails = await page.locator(".px-discussion dl").innerText();
  const estimated = Number(result.expandedDetails.match(/估算输入\s+([\d,]+) tokens/)?.[1].replaceAll(",", ""));
  assert.ok(estimated > 500_000 && estimated < 640_000, result.expandedDetails);
  result.steps.push("synthetic 600K usage reached the next 1M projection without an extra summary call");
  assert.deepEqual(result.pageErrors, []);
  result.passed = true;
  console.log("PASS", result.requests.map(r => [r.max_tokens, r.correctionInRequest]));
} catch (error) {
  result.error = error.message;
  if (page && !page.isClosed()) await screenshot("failure-" + Date.now());
  throw error;
} finally {
  await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");
  await app?.close();
  await endpoint.close();
  await rm(data, { recursive: true, force: true, maxRetries: 3 });
}
