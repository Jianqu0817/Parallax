import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { learningTools } from "../runtime/tools.ts";
import { Workspace } from "../services/workspace/index.ts";
import { pdfFixture } from "./pdf.mjs";

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "px-pixels-"));
  const path = join(dataDir, "图表.pdf");
  const store = new HistoryStore(dataDir);
  const workspace = new Workspace(dataDir);
  const library = openLibrary({ dataDir, pickPaths: async () => [path] }, store, workspace);
  t.after(async () => {
    library.close();
    store.db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  const scope = { kind: "free" };
  const { conversationId } = store.open(scope);
  await writeFile(path, pdfFixture([
    { stream: "BT /F1 12 Tf 20 50 Td (Table 1) Tj ET\n1 0 0 rg 100 50 100 50 re f\n" },
    { stream: "q 200 0 0 100 0 0 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID\n0044CC>\nEI Q\n" },
  ]));
  const [doc] = await library.api.importSources(conversationId, "files");
  const ref = { resourceId: doc.resourceId, revision: doc.revision };
  const anchors = [];
  const controller = new AbortController();
  const { signal } = controller;
  function tool(vision, extra) {
    const turn = { scope, conversationId, text: "图中是什么颜色？", sources: [ref], ...extra };
    const sources = library.sourceToolkit(turn, library.authorizedScope(turn), signal,
      anchor => anchors.push(anchor), [], false, vision);
    return learningTools({ turn, workspace, sources, signal, access: () => "read" })
      .find(entry => entry.name === "view_pdf_page");
  }
  return { tool, anchors, library, conversationId, path, ref, controller };
}

async function pixels({content}, expected) {
  assert.equal(content.length, 2, content[0].text);
  assert.deepEqual(JSON.parse(content[0].text), { title: "图表.pdf", pages: 2, ...expected });
  assert.equal(content[1].type, "image");
  assert.equal(content[1].mimeType, "image/png");
  const bitmap = await loadImage(Buffer.from(content[1].data, "base64"));
  assert.ok(Math.max(bitmap.width, bitmap.height) <= 1536);
  const context = createCanvas(bitmap.width, bitmap.height).getContext("2d");
  context.drawImage(bitmap, 0, 0);
  return {
    width: bitmap.width,
    color(x, y) {
      return [...context.getImageData(x * bitmap.width, y * bitmap.height, 1, 1).data];
    },
  };
}

test("原图、放大框和扫描页都返回真实 PNG，每次可重看，位置不冒充引文", async t => {
  const { tool, anchors, ref } = await setup(t);
  const view = tool(true);
  const page = { ...ref, page: 1, quote: "" };
  const full = await pixels(await view.execute("full", { page: 1 }), page);
  assert.deepEqual(full.color(.75, .25), [255, 0, 0, 255]);
  assert.deepEqual(full.color(.75, .75), [255, 255, 255, 255]);
  const region = { x: .5, y: 0, width: .5, height: .5 };
  for (let i = 0; i < 2; i++) {
    const crop = await pixels(await view.execute("crop", { page: 1, region }), { ...page, region });
    assert.ok(crop.width > full.width / 2);
    assert.deepEqual(crop.color(.05, .95), [255, 0, 0, 255]);
  }
  const scan = await pixels(await view.execute("scan", { ...ref, page: 2 }), { ...page, page: 2 });
  assert.deepEqual(scan.color(.5, .5), [0, 68, 204, 255]);
  assert.deepEqual(anchors, [page, { ...page, region }, { ...page, page: 2 }]);
});

test("仅选段、关闭视觉、越界、换版、撤权与取消均不返回页图", async t => {
  const { tool, library, conversationId, path, ref, anchors, controller } = await setup(t);
  assert.equal(tool(false), undefined);
  assert.equal(tool(true, { sources: [], selection: { ...ref, page: 1, quote: "Table 1" } }), undefined);
  const view = tool(true);
  async function denied(input, reason) {
    const { content } = await view.execute("blocked", input);
    assert.equal(content.length, 1);
    assert.match(content[0].text, reason);
  }
  await denied({ page: 1, resourceId: "other" }, /授权范围/);
  await denied({ page: 3 }, /页码/);
  await denied({ page: 1, region: { x: .5, y: 0, width: .6, height: 1 } }, /范围/);
  await writeFile(path, pdfFixture(["Replacement"]));
  const [updated] = await library.api.importSources(conversationId, "refresh");
  await denied({ page: 1 }, /已更新/);
  const current = tool(true, { sources: [updated] });
  const pending = current.execute("in-flight", { page: 1 });
  await library.api.revokeSource(conversationId, ref.resourceId);
  const { content } = await pending;
  assert.equal(content.length, 1);
  assert.match(content[0].text, /已撤权/);
  controller.abort();
  await assert.rejects(current.execute("cancel", { page: 1 }), { name: "AbortError" });
  assert.deepEqual(anchors, []);
});
