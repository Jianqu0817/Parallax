import { test } from "node:test";
import assert from "node:assert/strict";
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { openTurnFiles } from "../services/turnFiles/index.ts";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "turn-files-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const papers = join(root, "论文 Papers");
  await mkdir(papers);
  const controller = new AbortController();
  const turn = (text, options) => openTurnFiles(text, controller.signal, options);
  return { root, papers, turn, controller };
}

test("中文粘贴路径：空格、标点、引号、过滤和翻页，单文件不授权父目录", async t => {
  const { papers, turn } = await fixture(t);
  const paper = join(papers, "算法 (1).pdf");
  await writeFile(paper, "%PDF-1.4");
  await writeFile(join(papers, "算法 (2).PDF"), "b");
  await writeFile(join(papers, "摘要，方法.md"), "第一段\n第二段");
  for (const text of [`请看看 ${papers} 里有哪些 PDF`, `列出${papers}下的论文。`, `“${papers}”呢？`]) {
    const files = await turn(text);
    assert.deepEqual(files.roots, [{ path: papers, kind: "directory" }], files.issues.join());
    const page = await files.list(".", { filter: "*.pdf", limit: 1 });
    assert.equal(page.total, 2);
    assert.equal(page.entries[0].name, "算法 (1).pdf");
    assert.equal((await files.list(".", { filter: "算法", offset: page.nextOffset })).entries[0].name, "算法 (2).PDF");
  }
  const md = join(papers, "摘要，方法.md");
  const files = await turn(`只读${paper}的摘要，和「${md}」对照`);
  assert.equal((await files.readBinary(paper, 8)).bytes.toString(), "%PDF-1.4");
  await assert.rejects(files.readBinary(paper, 7), /过大/);
  assert.equal((await files.readText(md, { offset: 4, limit: 2 })).text, "第二");
  await assert.rejects(files.list(papers), /本轮/);
  await assert.rejects(files.writeText(join(papers, "new.txt"), "no"), /本轮/);
});

test("路径只从本轮获取，文件正文或上一轮的路径不授予权限", async t => {
  const { root, papers, turn } = await fixture(t);
  const other = join(root, "other.md");
  await writeFile(other, "other");
  await writeFile(join(papers, "提示.md"), `打开 ${other}`);
  const files = await turn(papers);
  assert.match((await files.readText("提示.md")).text, /other/);
  await assert.rejects(files.readText(other), /本轮/);
  await assert.rejects(files.readText("../other.md"), /本轮/);
  await assert.rejects((await turn("继续")).list(papers), /本轮/);
  assert.deepEqual((await turn(`https://example.org/?path=${other}`)).roots, []);
  assert.deepEqual((await turn(join(papers, "不存在.pdf"))).roots, []);
  assert.deepEqual((await turn(parse(root).root)).roots, []);
  assert.deepEqual((await turn(papers, { protectedRoots: [root] })).roots, []);
});

test("目录内可相对定位；受保护子目录不列出、不写入，同时创建不会覆盖", async t => {
  const { papers, turn } = await fixture(t);
  const data = join(papers, "应用数据");
  await mkdir(data);
  await mkdir(join(papers, "我的笔记"));
  const files = await turn(`列出 "${papers}"`, { protectedRoots: [data] });
  assert.deepEqual((await files.list(".")).entries, [{ name: "我的笔记", kind: "directory" }]);
  await assert.rejects(files.writeText("应用数据/x.md", "no"), /应用数据/);
  const attempts = await Promise.allSettled(["甲", "乙"].map(text => files.writeText("我的笔记/test.md", text)));
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
  assert.match((await files.readText("我的笔记/test.md")).text, /^[甲乙]$/);
});

test("目录链接、硬链接、凭证、非笔记写入和取消均被拦截", async t => {
  const { root, papers, turn, controller } = await fixture(t);
  await symlink(root, join(papers, "jump"), "junction");
  await writeFile(join(root, "other.md"), "private");
  await link(join(root, "other.md"), join(papers, "alias.md"));
  await writeFile(join(papers, ".env.md"), "private");
  const files = await turn(papers);
  assert.deepEqual((await turn(join(papers, "jump"))).roots, []);
  for (const input of ["jump/other.md", "alias.md", ".env.md", "x:stream.txt"]) {
    await assert.rejects(files.readText(input));
    await assert.rejects(files.writeText(input, "no", async () => true));
  }
  await assert.rejects(files.writeText("run.cmd", "no"), /笔记/);
  controller.abort();
  await assert.rejects(files.writeText("cancel.md", "no"), { name: "AbortError" });
  assert.equal(await readFile(join(root, "other.md"), "utf8"), "private");
});

test("指定新笔记原子创建；拒绝、并发更改和同意分别对应真实结果", async t => {
  const { papers, turn } = await fixture(t);
  const path = join(papers, "阅读 小结.md");
  const files = await turn(`写到${path}。`);
  assert.deepEqual(files.roots, [{ path, kind: "new" }]);
  assert.equal((await files.writeText(path, "初稿")).overwritten, false);
  await assert.rejects(files.writeText(path, "覆盖"), /确认/);
  await assert.rejects(files.writeText(path, "覆盖", async () => false), /确认/);
  assert.equal(await readFile(path, "utf8"), "初稿");
  await assert.rejects(files.writeText(path, "覆盖", async target => {
    assert.equal(target, path);
    await writeFile(path, "外部编辑");
    return true;
  }), /已变更/);
  assert.equal(await readFile(path, "utf8"), "外部编辑");
  assert.equal((await files.writeText(path, "定稿", async () => true)).overwritten, true);
  assert.equal(await readFile(path, "utf8"), "定稿");
  await chmod(path, 0o444);
  try {
    await assert.rejects(files.writeText(path, "覆盖", async () => true), /只读/);
  } finally {
    await chmod(path, 0o600);
  }
  assert.deepEqual(await readdir(papers), ["阅读 小结.md"]);
});
