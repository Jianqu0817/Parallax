import test from "node:test";
import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTurnFiles } from "../services/turnFiles/index.ts";
import { openJournal } from "../services/fileJournal/index.ts";
import { createLookup } from "../runtime/lookupTools.ts";
import { fileTools } from "../runtime/fileTools.ts";

async function setup(t) {
  const temp = await mkdtemp(join(tmpdir(), "px-files-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, "研究 材料"), other = join(temp, "其他资料"), dataDir = join(root, "应用数据");
  await mkdir(dataDir, { recursive: true });
  await mkdir(other);
  const controller = new AbortController();
  const signal = controller.signal;
  const files = await openTurnFiles("对照「" + other + "」的资料", signal, { workspace: root, protectedRoots: [dataDir] });
  const updates = [], approvals = [];
  let refused = false;
  const ctx = {
    root, dataDir, signal, files, mode: "off", activity: value => updates.push(value),
    access: () => "autonomous", writesBlocked: () => refused, declineWrite: () => { refused = true; },
    approve: async (op, target) => { approvals.push({ op, target }); return true; },
    async run(id, label, task) {
      const { data, effect } = await task();
      updates.push({ id, label, effect });
      return { content: [{ text: JSON.stringify(data) }] };
    },
  };
  const tools = [...createLookup(ctx).tools, ...fileTools(ctx)];
  async function call(name, params = {}) {
    const tool = tools.find(tool => tool.name === name);
    assert.ok(tool, name);
    const result = await tool.execute(name, params);
    return JSON.parse(result.content[0].text);
  }
  return { root, dataDir, other, ctx, files, approvals, updates, call, controller, journal: openJournal(dataDir, root) };
}

test("工作区和本轮路径并集：相对路径以工作区为准；临时目录不获编辑或历史权限", async t => {
  const { files, root, other, call, journal, ctx } = await setup(t);
  const paper = join(other, "表.csv");
  await writeFile(paper, "a,b");
  assert.equal(await files.resolvePath(".", "directory"), root);
  assert.equal(await files.resolvePath(paper, "either"), paper);
  await assert.rejects(files.resolvePath(paper, "directory"));
  await assert.rejects(files.resolvePath("missing.md", "either"));
  await assert.rejects(call("edit_file", { path: paper, oldText: "a", newText: "x" }));
  assert.equal((await call("write_file", { path: join(other, "memo.md"), text: "临时笔记" })).overwritten, false);
  assert.equal((await call("write_file", { path: join(other, "task.py"), text: "pass" })).ok, false);
  assert.deepEqual(await journal.history(), []);
  const next = await openTurnFiles("继续", ctx.signal);
  await assert.rejects(next.resolvePath(paper, "file"), /本轮/);
  assert.deepEqual(fileTools({ ...ctx, root: undefined, files: next }), []);
});

test("工作区写入、定点编辑、移动、回收，重开后逐项撤销；内容不进入历史投影", async t => {
  const { root, dataDir, other, call, approvals, updates, journal } = await setup(t);
  const folder = await call("create_directory", { path: "成果" });
  const created = await call("write_file", { path: "实验.py", text: "print('原始实验')\r\n" });
  assert.deepEqual(updates.at(-1).effect.refresh, ["files"]);
  assert.equal((await call("read_file", { path: "实验.py" })).text, "print('原始实验')\r\n");
  const changed = await call("edit_file", { path: "实验.py", oldText: "原始实验", newText: "$&新数据" });
  assert.equal(await readFile(created.path, "utf8"), "print('$&新数据')\r\n");
  const moved = await call("move_file", { path: "实验.py", destination: "成果/新实验.py" });
  await assert.rejects(readFile(created.path), { code: "ENOENT" });
  const deleted = await call("delete_file", { path: "成果/新实验.py" });
  await assert.rejects(readFile(deleted.path), { code: "ENOENT" });
  assert.equal(approvals.length, 3);
  const history = await call("file_history");
  assert.equal(history.length, 5);
  assert.doesNotMatch(JSON.stringify(history), /原始实验|新数据/);
  const foreign = openJournal(dataDir, other);
  assert.deepEqual(await foreign.history(), []);
  await assert.rejects(foreign.undo(deleted.id));
  await openJournal(dataDir, await realpath(root)).undo(deleted.id);
  assert.equal(await readFile(deleted.path, "utf8"), "print('$&新数据')\r\n");
  await assert.rejects(journal.undo(folder.id), /空文件夹/);
  await call("undo_file", { id: moved.id });
  await journal.undo(changed.id);
  assert.equal(await readFile(created.path, "utf8"), "print('原始实验')\r\n");
  await journal.undo(created.id);
  await journal.undo(folder.id);
  assert.deepEqual(await readdir(root), ["应用数据"]);
  assert.ok((await journal.history()).every(item => item.undone));
});

test("工作区拒绝越权、链接、敏感文本、换目标和取消；确认后复核原件", async t => {
  const { root, other, call, journal, files, controller, ctx } = await setup(t);
  await writeFile(join(other, "外部.txt"), "private");
  await symlink(other, join(root, "jump"), "junction");
  await link(join(other, "外部.txt"), join(root, "alias.txt"));
  for (const path of ["jump/外部.txt", "alias.txt", ".env.md", "应用数据/笔记.md", "../笔记.md", "secret.json", "x:stream.txt"]) {
    await assert.rejects(files.resolvePath(path, "either"));
    await assert.rejects(journal.writeText(path, "new", async () => true));
  }
  await assert.rejects(journal.writeText("x.py", "password = 'not-a-real-secret'"), /凭证/);
  const source = await journal.writeText("测试.tex", "x+x");
  const dest = await journal.writeText("结果.tex", "y");
  await assert.rejects(call("edit_file", { path: source.path, oldText: "x", newText: "z" }), /一处/);
  await assert.rejects(call("move_file", { path: source.path, destination: dest.path }), /已存在/);
  await assert.rejects(journal.writeText(source.path, "覆盖", async path => {
    await writeFile(path, "外部编辑");
    return true;
  }), /已变更/);
  await assert.rejects(journal.undo(source.id), /已变更/);
  assert.equal(await readFile(source.path, "utf8"), "外部编辑");
  assert.equal(await readFile(join(other, "外部.txt"), "utf8"), "private");
  assert.equal((await journal.history()).length, 2);
  assert.deepEqual(fileTools({ ...ctx, access: () => "read" }).map(tool => tool.name), ["file_history"]);
  ctx.access = () => "read";
  await assert.rejects(call("delete_file", { path: dest.path }), /仅阅读/);
  ctx.access = () => "autonomous";
  controller.abort();
  await assert.rejects(call("create_directory", { path: "取消" }), { name: "AbortError" });
});

test("拒绝覆盖同时阻止改用其他写工具；回收后同名外部文件不可被撤销覆盖", async t => {
  const { ctx, call, journal } = await setup(t);
  const original = await call("write_file", { path: "结果.csv", text: "1,2" });
  const replaced = await call("write_file", { path: "结果.csv", text: "3,4" });
  assert.equal(replaced.overwritten, true);
  await journal.undo(replaced.id);
  ctx.approve = async () => false;
  assert.equal((await call("write_file", { path: "结果.csv", text: "5,6" })).declined, true);
  await assert.rejects(call("delete_file", { path: "结果.csv" }), /拒绝/);
  assert.equal(await readFile(original.path, "utf8"), "1,2");
  const deleted = await journal.moveOrDelete("结果.csv", { type: "delete" }, async () => true);
  await writeFile(original.path, "外部编辑");
  await assert.rejects(journal.undo(deleted.id), /已有文件/);
  assert.equal(await readFile(original.path, "utf8"), "外部编辑");
});
