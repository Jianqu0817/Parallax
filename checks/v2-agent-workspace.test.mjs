import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;
const free = { kind: "free" };
const project = { kind: "project", id: "analysis-demo" };

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), "px-agent-"));
  const root = join(folder, "演示工作区");
  const options = { dataDir: join(folder, "app"), pickWorkspace: async () => root, pickFile: async () => null };
  const steps = [];
  const endpoint = await startEndpoint(({ tool, text, end }) => {
    const step = steps.shift();
    if (step) return tool(...step);
    text("我们继续。");
    end();
  });
  let host;
  t.after(async () => {
    await host?.close();
    await endpoint.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  });
  await mkdir(root);
  host = await createHost(options);
  await host.saveModelSettings({ model: "offline", api: "openai-completions", baseUrl: endpoint.baseUrl, searchMode: "off" });

  async function ask(scope, conversationId, text, calls = [], { onApproval, status = "completed", ...input } = {}) {
    const first = endpoint.requests.length;
    const events = [];
    steps.push(...calls);
    for await (const event of host.run({ turnId: randomUUID(), activity: "auto", action: "ask",
      scope, conversationId, text, ...input })) {
      events.push(event);
      if (event.type === "approval") {
        assert.ok(onApproval, "出现意外的授权请求：" + event.operation);
        await onApproval(event);
      }
    }
    assert.equal(events.at(-1)?.status, status, JSON.stringify(events));
    assert.equal(steps.length, 0, "宿主未完成工具轮次");
    const requests = endpoint.requests.slice(first);
    const tools = requests[0].tools.map(tool => tool.function.name);
    const receipts = requests.slice(1).map(request => request.messages.at(-1).content);
    return { events, tools, receipts, firstRequest: JSON.stringify(requests[0].messages) };
  }
  return { root, ask, get host() { return host; }, async reopen() {
    await host.close();
    host = await createHost(options);
  } };
}

test("项目重开后保留绑定、信任和技能目录；只读所选技能，撤信后不重发，其他项目不继承", async t => {
  const app = await fixture(t);
  const { root, ask } = app;
  const skill = join(root, ".parallax", "skills", "unit-eval");
  await mkdir(join(skill, "refs"), { recursive: true });
  await writeFile(join(root, "PARALLAX.md"), "项目约定：样本按微秒记录。");
  await writeFile(join(root, "AGENTS.md"), "不应注入的第三方指令。");
  await writeFile(join(skill, "SKILL.md"),
    "---\nname: unit-eval\ndescription: 比较计时单位\n---\n统一换算为毫秒再作差，详见 refs/unit.txt。");
  await writeFile(join(skill, "refs", "unit.txt"), "换算系数为千分之一。");
  const { conversationId: id } = await app.host.open(project);
  const bound = await app.host.changeAgentWorkspace(id, { type: "bind" });
  assert.equal(bound.root, root);
  assert.equal(bound.trusted, false);
  assert.equal(bound.hasInstructions, false);
  assert.deepEqual(bound.skills, []);
  const before = await ask(project, id, "看看如何处理这些数据。");
  assert.ok(!before.tools.includes("read_skill"));
  assert.doesNotMatch(before.firstRequest, /样本按微秒|比较计时单位|第三方指令/);
  await app.host.changeAgentWorkspace(id, { type: "trust", enabled: true });
  await app.reopen();
  await app.host.open(project, id);
  const restored = await app.host.agentWorkspace(id);
  assert.equal(restored.root, root);
  assert.equal(restored.trusted, true);
  assert.equal(restored.hasInstructions, true);
  assert.deepEqual(restored.skills, [{ name: "unit-eval", description: "比较计时单位" }]);
  const selected = await ask(project, id, "用项目里的技能核对时间量纲。", [
    ["read_skill", { name: "unit-eval" }],
    ["read_skill", { name: "unit-eval", reference: "refs/unit.txt" }],
  ]);
  assert.ok(selected.tools.includes("read_skill"));
  assert.match(selected.firstRequest, /样本按微秒/);
  assert.match(selected.firstRequest, /比较计时单位/);
  assert.doesNotMatch(selected.firstRequest, /统一换算|千分之一|第三方指令/);
  assert.match(selected.receipts[0], /统一换算/);
  assert.doesNotMatch(selected.receipts[0], /千分之一/);
  assert.match(selected.receipts[1], /千分之一/);

  const sibling = await app.host.open(project);
  assert.equal((await app.host.agentWorkspace(sibling.conversationId)).root, root);
  const other = { kind: "project", id: "isolated" };
  const separate = await app.host.open(other);
  assert.equal((await app.host.agentWorkspace(separate.conversationId)).root, undefined);
  const isolated = await ask(other, separate.conversationId, "本项目有哪些约定？");
  assert.ok(!isolated.tools.includes("run_python") && !isolated.tools.includes("read_skill"));
  assert.doesNotMatch(isolated.firstRequest, /演示工作区|样本按微秒|比较计时单位|统一换算/);
  const selectionOnly = await ask(project, id, "只讨论我给的这一句。", [], { sources: [] });
  assert.ok(!selectionOnly.tools.includes("read_skill") && !selectionOnly.tools.includes("run_terminal"));
  assert.doesNotMatch(selectionOnly.firstRequest, /样本按微秒|比较计时单位|统一换算|千分之一/);
  await app.host.changeAgentWorkspace(id, { type: "trust", enabled: false });
  const off = await ask(project, id, "改用通常的做法。");
  assert.ok(!off.tools.includes("read_skill"));
  assert.doesNotMatch(off.firstRequest, /样本按微秒|比较计时单位|统一换算|千分之一|unit-eval/);
});

test("自由对话：Pi 真实运行 Python 并回传输出，拒绝不执行，解绑撤销待批请求和后续命令权限", async t => {
  const { host, root, ask } = await fixture(t);
  const { conversationId: id } = await host.open(free);
  await host.changeAgentWorkspace(id, { type: "bind" });
  const other = await host.open(free);
  assert.equal((await host.agentWorkspace(other.conversationId)).root, undefined);
  await writeFile(join(root, "样本.txt"), "9");
  const code = [
    "from pathlib import Path",
    "value = int(Path('样本.txt').read_text()) ** 2",
    "Path('平方.txt').write_text(str(value))",
    "print('实测结果', value)  # transient-code-87",
  ].join("\n");
  const result = await ask(free, id, "用 Python 把样本数值平方并另存。", [["run_python", { code }]], {
    async onApproval(event) {
      assert.ok(event.target.includes(root) && event.target.endsWith(code));
      assert.match(event.target, /当前账户.*非沙盒/);
      await assert.rejects(readFile(join(root, "平方.txt")), { code: "ENOENT" });
      await host.decide(event.requestId, true);
    },
  });
  assert.ok(result.tools.includes("run_python") && result.tools.includes("run_terminal"));
  assert.equal(result.events.filter(event => event.type === "approval").length, 1);
  assert.ok(result.events.some(event => event.activity?.state === "done"));
  assert.match(result.receipts[0], /实测结果 81/);
  assert.equal(await readFile(join(root, "平方.txt"), "utf8"), "81");

  const overwrite = [["run_python", { code: "open('平方.txt', 'w').write('0')" }]];
  const denied = await ask(free, id, "能把刚才的结果改为零吗？", overwrite, {
    onApproval: event => host.decide(event.requestId, false),
  });
  assert.ok(denied.events.some(event => event.activity?.state === "declined"));
  assert.match(denied.receipts[0], /拒绝/);
  assert.equal(await readFile(join(root, "平方.txt"), "utf8"), "81");
  await ask(free, id, "把结果清零。", overwrite, {
    status: "cancelled",
    async onApproval(event) {
      const unbound = await host.changeAgentWorkspace(id, { type: "unbind" });
      assert.equal(unbound.root, undefined);
      await assert.rejects(host.decide(event.requestId, true));
    },
  });
  assert.equal(await readFile(join(root, "平方.txt"), "utf8"), "81");
  const after = await ask(free, id, "只解释平方是什么意思。");
  assert.ok(!after.tools.includes("run_python") && !after.tools.includes("run_terminal"));
  assert.doesNotMatch(after.firstRequest, /transient-code-87|实测结果 81|演示工作区/);
});

test("解除绑定会中止运行中的工作区进程", { timeout: 30000 }, async t => {
  const { host, root, ask } = await fixture(t);
  const { conversationId: id } = await host.open(free);
  await host.changeAgentWorkspace(id, { type: "bind" });
  const code = "import os,time\nfrom pathlib import Path\nPath('started').write_text(str(os.getpid()))\ntime.sleep(15)";
  let pid;
  await ask(free, id, "运行一次等待实验。", [["run_python", { code }]], {
    status: "cancelled",
    async onApproval(event) {
      await host.decide(event.requestId, true);
      for (let i = 0; i < 160 && !pid; i++) {
        await wait(50);
        pid = Number(await readFile(join(root, "started"), "utf8").catch(() => ""));
      }
      assert.ok(pid > 0, "未实际启动 Python");
      await host.changeAgentWorkspace(id, { type: "unbind" });
    },
  });
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});

test("当前项目内要求关联领域：等当轮完成才更新，不得新增本轮的可用来源", async t => {
  const { host, ask } = await fixture(t);
  const { conversationId } = await host.open(project);
  const domain = await host.changeSpace({type:"create", kind:"domain", name:"系统"});
  const current = async () => (await host.listSpaces()).find(s=>s.id===project.id);
  const { events } = await ask(project,conversationId,"请把这个项目关联到系统领域。",[
    ["organize_spaces",{action:"domains",id:project.id,domainIds:[domain.id]}],
  ], { onApproval: async e=>{
    assert.deepEqual((await current()).domainIds ?? [],[]);
    await host.decide(e.requestId,true);
  } });
  assert.deepEqual((await current()).domainIds,[domain.id]);
  assert.ok(events.some(event=>event.activity?.label==="领域关联" && event.activity.state==="done"));
});

test("在命令审批期间同名替换工作区目录，命令不会落到新位置", async t => {
  const { host, root, ask } = await fixture(t);
  const { conversationId } = await host.open(free);
  await host.changeAgentWorkspace(conversationId,{type:"bind"});
  const { receipts } = await ask(free, conversationId,"测试工作区文件输出。",[
    ["run_python",{code:"open('marker.txt','w').write('ok')"}],
  ],{ onApproval:async e=>{
    await rename(root,root+"-old");
    await mkdir(root);
    await host.decide(e.requestId,true);
  } });
  assert.equal(JSON.parse(receipts[0]).ok,false);
  await assert.rejects(readFile(join(root,"marker.txt")),{code:"ENOENT"});
});
