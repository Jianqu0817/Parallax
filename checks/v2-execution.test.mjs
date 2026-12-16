import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { executionTools, projectResources } from "../runtime/executionTools.ts";
import { openTurnFiles } from "../services/turnFiles/index.ts";

const windows = process.platform === "win32";
const untrusted = { instruction: "", skills: [] };

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), "px-exec-"));
  const root = join(folder, "实验 项目");
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  });
  await mkdir(root);
  const signal = controller.signal;
  const files = await openTurnFiles("", signal, { workspace: root });
  const approvals = [];
  let blocked = false;
  const ctx = {
    root, signal, files,
    run: (_id, _label, action) => action(),
    access: () => "autonomous",
    writesBlocked: () => blocked,
    declineWrite: () => { blocked = true; },
    approve: async (operation, target) => { approvals.push({ operation, target }); return true; },
  };
  function tools(resources = untrusted) {
    return Object.fromEntries(executionTools(ctx, resources).map(tool => [tool.name, tool.execute]));
  }
  return { ctx, root, folder, controller, approvals, tools };
}

test("绑定目录：Python 隔离模式和终端逐次展示命令，使用真实文件，不继承宿主密钥", async t => {
  const { root, approvals, tools, ctx } = await fixture(t);
  process.env.PARALLAX_TEST_API_KEY = "test-only";
  t.after(() => { delete process.env.PARALLAX_TEST_API_KEY; });
  await writeFile(join(root, "输入.txt"), "21");
  const code = [
    "import sys, os, pathlib",
    "assert sys.flags.isolated == 1 and 'PARALLAX_TEST_API_KEY' not in os.environ",
    "value = int(pathlib.Path('输入.txt').read_text()) * 2",
    "pathlib.Path('结果.txt').write_text(str(value))",
    "print('计算得', value)",
  ].join("\n");
  ctx.access = () => "full";
  const { run_python, run_terminal } = tools();
  const python = await run_python("one", { code });
  assert.equal(python.data.ok, true, python.data.output);
  assert.match(python.data.output, /计算得 42/);
  assert.equal(await readFile(join(root, "结果.txt"), "utf8"), "42");
  const command = windows
    ? 'if ($env:PARALLAX_TEST_API_KEY) { exit 3 }\n"终端：$(Get-Content -LiteralPath \'结果.txt\')"'
    : 'test -z "$PARALLAX_TEST_API_KEY" && echo "终端：$(cat 结果.txt)"';
  const shell = await run_terminal("two", { command });
  assert.equal(shell.data.ok, true, shell.data.output);
  assert.equal(shell.data.output.trim(), "终端：42");
  assert.equal(approvals.length, 2);
  for (const [i, text] of [code, command].entries()) {
    assert.ok(approvals[i].target.includes(root));
    assert.match(approvals[i].target, /当前账户.*非沙盒/);
    assert.ok(approvals[i].target.endsWith(text));
  }
});

test("WindowsApps 别名拒绝访问时，确认并运行系统 PowerShell 和 PATH 后续的 Python", { skip: !windows }, async t => {
  const { folder, approvals, tools } = await fixture(t);
  const aliases = join(folder, "WindowsApps");
  const originalPath = process.env.PATH;
  const stat = fs.statSync;
  const mock = t.mock.method(fs, "statSync", (path, options) => {
    if (path === join(aliases, "pwsh.exe")) throw Object.assign(new Error(), { code: "EACCES" });
    if (path === join(aliases, "python.exe")) throw Object.assign(new Error(), { code: "EPERM" });
    return stat(path, options);
  });
  syncBuiltinESMExports();
  t.after(() => {
    process.env.PATH = originalPath;
    mock.mock.restore();
    syncBuiltinESMExports();
  });

  const { run_python, run_terminal } = tools();
  process.env.PATH = aliases;
  const command = "Write-Output (19+23)";
  const shell = await run_terminal("terminal", { command });
  const fallback = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  assert.ok(approvals[0].target.includes("程序：" + fallback));
  assert.ok(approvals[0].target.endsWith(command));
  assert.equal(shell.data.exitCode, 0, shell.data.output);
  assert.equal(shell.data.output.trim(), "42");

  process.env.PATH = aliases + delimiter + originalPath;
  const python = await run_python("python", { code: "import sys; print(sys.executable)" });
  assert.equal(python.data.exitCode, 0, python.data.output);
  assert.ok(approvals[1].target.includes("程序：" + python.data.output.trim() + " -I -B -X utf8 -"));
});

test("未绑定、只读、确认时降权或拒绝都不能执行；拒绝后不换用终端", async t => {
  const { ctx, tools, root } = await fixture(t);
  assert.deepEqual(executionTools({ ...ctx, root: undefined }, untrusted), []);
  const mentioned = await openTurnFiles('"' + root + '"', ctx.signal);
  assert.deepEqual(executionTools({ ...ctx, files: mentioned }, untrusted), []);
  const { run_python, run_terminal } = tools();
  const code = "open('denied.txt', 'w').write('no')";
  ctx.approve = async () => { ctx.access = () => "read"; return true; };
  await assert.rejects(run_python("one", { code }), /仅阅读/);
  assert.deepEqual(tools(), {});
  ctx.access = () => "full";
  ctx.approve = async () => false;
  await assert.rejects(run_python("two", { code }), /已拒绝/);
  await assert.rejects(run_terminal("three", { command: "echo no > denied.txt" }), /本轮已拒绝/);
  await assert.rejects(readFile(join(root, "denied.txt")), { code: "ENOENT" });
});

test("区分非零退出、输出截断和超时", async t => {
  const { tools } = await fixture(t);
  const { run_python, run_terminal } = tools();
  const large = await run_python("one", { code: "print('x' * 200000)\nraise SystemExit(7)" });
  assert.equal(large.data.ok, false);
  assert.equal(large.data.exitCode, 7);
  assert.equal(large.data.truncated, true);
  assert.ok(large.data.output.length <= 51200);
  const timed = await run_terminal("two", { command: windows ? "Start-Sleep -Seconds 12" : "sleep 12", timeout: 1 });
  assert.equal(timed.data.ok, false);
  assert.equal(timed.data.timedOut, true);
});

test("取消后停止实际运行的 Python 和子进程", async t => {
  const { tools, root, controller } = await fixture(t);
  const code = [
    "import os, sys, subprocess, time, pathlib",
    "p = subprocess.Popen([sys.executable, '-I', '-c', 'import time; time.sleep(20)'])",
    "pathlib.Path('running').write_text(f'{os.getpid()} {p.pid}')",
    "p.wait()",
  ].join("\n");
  const task = tools().run_python("cancel", { code });
  const stopped = assert.rejects(task, { name: "AbortError" });
  let running;
  for (let count = 0; count < 150 && !running; count++) {
    await wait(50);
    running = await readFile(join(root, "running"), "utf8").catch(() => "");
  }
  controller.abort();
  await stopped;
  assert.match(running, /^\d+ \d+$/);
  for (const pid of running.split(" ").map(Number)) {
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  }
});

test("可信指令只收录技能元数据，按需读正文和本技能参考；不跟随链接或加载插件", async t => {
  const { ctx, root, folder, tools } = await fixture(t);
  const dir = join(root, ".parallax", "skills", "compare");
  await mkdir(join(dir, "refs"), { recursive: true });
  await writeFile(join(root, "PARALLAX.md"), "先说明单位。");
  await writeFile(join(dir, "SKILL.md"), "---\nname: compare\ndescription: 比较数据\n---\n只比较同一口径。");
  await writeFile(join(dir, "refs", "unit.txt"), "单位为秒。");
  await writeFile(join(dir, "index.js"), "throw Error('不要执行')");
  await mkdir(join(folder, "other"));
  await writeFile(join(folder, "other", "private.txt"), "不应被读到");
  await symlink(join(folder, "other"), join(dir, "outside"), windows ? "junction" : "dir");
  assert.equal(tools().read_skill, undefined);
  ctx.access = () => "read";
  const resources = await projectResources(root, ctx.signal);
  assert.deepEqual(resources, { instruction: "先说明单位。", skills: [{ name: "compare", description: "比较数据" }] });
  const { read_skill } = tools(resources);
  const read = reference => read_skill("skill", { name: "compare", reference });
  assert.equal((await read()).data.text, "只比较同一口径。");
  assert.equal((await read("refs/unit.txt")).data.text, "单位为秒。");
  await assert.rejects(read("../../../PARALLAX.md"), /相对路径/);
  await assert.rejects(read("outside/private.txt"), /链接/);
  await assert.rejects(read_skill("other", { name: "not-listed" }), /未找到/);
});
