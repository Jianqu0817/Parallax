import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { pageText, turn } from "../contracts/examples.ts";
import { Workspace } from "../services/workspace/index.ts";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "parallax-source-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dataDir = join(root, "data");
  return { root, dataDir, workspace: new Workspace(dataDir) };
}

test("第 3 页选段仅在原会话、原版本和原页生效，重开后不随文件改写", async t => {
  const { root, dataDir, workspace } = await fixture(t);
  const file = join(root, "测试论文.txt");
  await writeFile(file, "标题\f摘要\f" + pageText);
  const { conversationId, selection } = turn;
  const source = await workspace.bind(conversationId, file);
  const { resourceId, revision } = source;
  const anchor = { ...selection, resourceId, revision };
  assert.equal(source.pages, 3);
  assert.equal(source.title, basename(file));
  await writeFile(file, "改版");
  const reopened = new Workspace(dataDir);
  const updated = await reopened.bind(conversationId, file);
  assert.equal(await reopened.readPage(resourceId, revision, 3), pageText);
  await reopened.verify(conversationId, anchor);
  await assert.rejects(reopened.verify("other", anchor), /当前会话/);
  await assert.rejects(reopened.readPage(resourceId, updated.revision, 3), /版本/);
  await assert.rejects(reopened.readPage(resourceId, revision, 0), /页码/);
  await assert.rejects(reopened.verify(conversationId, { ...anchor, page: 2 }), /原文/);
  await assert.rejects(reopened.verify(conversationId, { ...anchor, quote: "表3" }), /原文/);
  await assert.rejects(reopened.verify(conversationId, { ...anchor, quote: "" }), /原文/);
});

test("手稿含可追溯原文，拒绝越界路径、错引和覆盖已有手稿", async t => {
  const { root, dataDir, workspace } = await fixture(t);
  const original = join(root, "读书记录.md");
  await writeFile(original, "# 我的笔记");
  const { resourceId, revision } = await workspace.bind("A", original);
  const anchor = { resourceId, revision, page: 1, quote: "我的笔记" };
  await assert.rejects(workspace.saveNote("B", "t1", "错引", anchor), /当前会话/);
  await assert.rejects(workspace.saveNote("../outside", "t1", "越界"), /会话/);
  assert.deepEqual(await readdir(dataDir), ["sources"]);
  const note = await workspace.saveNote("A", "t1", "## 一条旁注", anchor);
  assert.equal(note, join("视差手稿", "草稿", "会话-A", "手稿-t1.md"));
  const saved = await readFile(join(dataDir, note), "utf8");
  assert.ok(saved.includes(revision) && saved.includes(anchor.quote) && saved.includes("## 一条旁注"));
  await writeFile(join(dataDir, note), "用户修改");
  await assert.rejects(workspace.saveNote("A", "t1", "覆盖"), /未覆盖/);
  assert.equal(await readFile(join(dataDir, note), "utf8"), "用户修改");
  assert.equal(await readFile(original, "utf8"), "# 我的笔记");
  const other = await workspace.saveNote("B", "../t:1", "新旁注");
  assert.ok(other.startsWith(join("视差手稿", "草稿", "会话-B", "手稿-")));
  assert.ok((await readFile(join(dataDir, other), "utf8")).includes('turnId: "../t:1"'));
});

test("工作区不沿目录联接点写入外部目录", async t => {
  const { root, dataDir, workspace } = await fixture(t);
  const outside = join(root, "outside");
  await mkdir(dataDir);
  await mkdir(outside);
  await symlink(outside, join(dataDir, "视差手稿"), "junction");
  await assert.rejects(workspace.saveNote("A", "t1", "越界"), /链接/);
  assert.deepEqual(await readdir(outside), []);
});

import { pdfFixture } from "./pdf.mjs";
test("PDF 按页取字，空白页和无法解析的文件有明确提示", async t => {
  const { root, workspace } = await fixture(t);
  const file = join(root, "paper.pdf");
  await writeFile(file, pdfFixture(["First", "", "Last page"]));
  const { resourceId, revision, pages } = await workspace.bind("A", file);
  assert.equal(pages, 3);
  assert.equal(await workspace.readPage(resourceId, revision, 3), "Last page");
  await assert.rejects(workspace.readPage(resourceId, revision, 2), /没有可提取/);
  await writeFile(file, "not a pdf");
  await assert.rejects(workspace.bind("A", file), /无法解析/);
});

test("新旧 PDF 保留页图，跨会话更新和错框引用均无效", async t => {
  const { root, dataDir, workspace } = await fixture(t);
  const file = join(root, "versions.pdf");
  const graph = "1 0 0 rg 130 10 40 30 re f\n";
  await writeFile(file, pdfFixture(["Intro", "", {
    stream: graph + "0 0 0 rg BT /F1 12 Tf 20 70 Td (Table 1) Tj 0 -40 Td (Total) Tj ET\n",
  }]));
  const first = await workspace.bind("A", file);
  const original = { resourceId: first.resourceId, revision: first.revision, page: 3 };
  const updated = pdfFixture(["Replacement"]);
  await writeFile(file, updated);
  await assert.rejects(workspace.bind("B", file, first.resourceId), /当前会话/);
  const second = await workspace.bind("A", file, first.resourceId);
  assert.equal(first.resourceId, second.resourceId);
  assert.notEqual(first.revision, second.revision);
  assert.equal(await readFile(file, "utf8"), updated);
  const reopened = new Workspace(dataDir);
  const blocks = await reopened.blocks("A", first);
  assert.deepEqual(blocks.map(block => block.page), [1, 3]);
  assert.equal(blocks[1].text, "Table 1\nTotal");
  assert.equal((await reopened.blocks("A", second))[0].text, "Replacement");
  assert.equal((await reopened.pageView("A", { ...first, page: 2 })).status, "empty");
  const view = await reopened.pageView("A", original);
  assert.equal(view.status, "text");
  assert.match(view.image, /^data:image\/png;base64,/);
  assert.equal(view.spans[0].text, "Table 1");
  assert.equal(view.spans[0].region.x, 0.1);
  const label = await reopened.selectRegion("A", original, { x: 0.05, y: 0.1, width: 0.4, height: 0.3 });
  assert.equal(label.quote, "Table 1");
  await reopened.verify("A", label);
  await assert.rejects(reopened.verify("A", { ...label, quote: "Total" }), /原文/);
  await assert.rejects(reopened.verify("A", { ...label, revision: undefined }), /版本/);
  await assert.rejects(reopened.blocks("B", first), /当前会话/);
  await assert.rejects(reopened.pageView("B", original), /当前会话/);
  const graphBox = { x: 0.6, y: 0.55, width: 0.3, height: 0.4 };
  const image = await reopened.selectRegion("A", original, graphBox);
  assert.deepEqual(image, { ...original, region: graphBox, quote: "" });
  const note = await reopened.saveNote("A", "graph", "图示", image);
  assert.ok((await readFile(join(dataDir, note), "utf8")).includes(JSON.stringify(graphBox)));
  await assert.rejects(reopened.verify("B", image), /当前会话/);
  await assert.rejects(reopened.verify("A", { ...image, region: { ...graphBox, width: 0.6 } }), /范围/);
  await assert.rejects(reopened.verify("A", { ...image, region: { ...graphBox, y: 0 } }), /空白/);
  await assert.rejects(reopened.verify("A", { ...image, region: undefined }), /原文/);
});

test("纯图 PDF 可定位但不产生 OCR 引文，v0 的旧 PDF 文字快照仍可读", async t => {
  const { root, dataDir, workspace } = await fixture(t);
  const file = join(root, "scan.pdf");
  const stream = "q 200 0 0 100 0 0 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID\n0044CC>\nEI Q\n";
  await writeFile(file, pdfFixture([{ stream }]));
  const source = await workspace.bind("A", file);
  const page = { ...source, page: 1 };
  const view = await workspace.pageView("A", page);
  assert.equal(view.status, "image_only");
  assert.match(view.detail, /扫描.*未做 OCR/);
  assert.deepEqual(await workspace.blocks("A", page), []);
  const anchor = await workspace.selectRegion("A", page, { x: 0, y: 0, width: 1, height: 1 });
  assert.equal(anchor.quote, "");
  await workspace.verify("A", anchor);
  const legacy = { conversationId: "A", title: "scan.pdf", revision: "old", pages: ["Original"] };
  await writeFile(join(dataDir, "sources", "legacy.json"), JSON.stringify(legacy));
  await workspace.bind("A", file, "legacy");
  const old = await workspace.pageView("A", { resourceId: "legacy", revision: "old", page: 1 });
  assert.equal(old.text, "Original");
  assert.equal(old.image, undefined);
  assert.match(old.detail, /旧版/);
});
