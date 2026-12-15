import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readExperiment, runExperiment, searchPapers } from "../services/praxis/index.ts";

const title = "Efficient Memory Management for Large Language Model Serving with PagedAttention";
const live = process.env.PARALLAX_CHECK_CROSSREF === "1";

test("公开检索命中 PagedAttention 的 DOI 与出版年", { skip: !live }, async () => {
  const papers = await searchPapers(title, new AbortController().signal);
  const paper = papers.find(item => item.url === "https://doi.org/10.1145/3600006.3613165");
  assert.equal(paper?.title, title);
  assert.equal(paper.year, 2023);
  assert.equal(typeof paper.abstract, "string");
});

test("取消公开检索会中止在途请求", async t => {
  if (!live) {
    t.mock.method(globalThis, "fetch", (_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
  }
  const controller = new AbortController();
  const pending = searchPapers(title, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "parallax-praxis-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  return { dataDir, runId: randomUUID(), signal: new AbortController().signal };
}

test("固定排序合成回放：误差减小而执行轨迹和按时交付数相同，重开复用首次产物", async t => {
  const { dataDir, runId, signal } = await fixture(t);
  assert.equal(await readExperiment(dataDir, runId), null);
  const result = await runExperiment(dataDir, runId, signal);
  assert.match(result.summary, /合成实验/);
  const path = join(dataDir, result.path);
  const saved = await stat(path);
  const { synthetic, A, B, changed } = JSON.parse(await readFile(path, "utf8"));
  assert.equal(synthetic, true);
  assert.deepEqual([A.maeTokens, B.maeTokens], [3, 1]);
  assert.deepEqual(A.trace, [
    { id: 2, finishMs: 3, onTime: true },
    { id: 3, finishMs: 8, onTime: true },
    { id: 1, finishMs: 16, onTime: false },
  ]);
  assert.deepEqual(B.trace, A.trace);
  assert.deepEqual([changed, A.delivered, B.delivered], [0, 2, 2]);

  const reopened = await import("../services/praxis/index.ts?reopened");
  assert.deepEqual(await reopened.readExperiment(dataDir, runId), result);
  assert.deepEqual(await reopened.runExperiment(dataDir, runId, signal), result);
  assert.equal((await stat(path)).mtimeMs, saved.mtimeMs);
  const next = await runExperiment(dataDir, randomUUID(), signal);
  assert.notEqual(next.path, result.path);
  const incomplete = JSON.stringify({ runId, completedAt: new Date().toISOString(), synthetic: true });
  await writeFile(path, incomplete);
  await assert.rejects(runExperiment(dataDir, runId, signal), /回执/);
  assert.equal(await readFile(path, "utf8"), incomplete);
});

test("实验拒绝路径穿越、目录链接和中途取消，不发布回执", async t => {
  const { dataDir, runId, signal } = await fixture(t);
  await assert.rejects(runExperiment(dataDir, "../outside", signal), /UUID/);
  const controller = new AbortController();
  const pending = runExperiment(dataDir, runId, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(await readExperiment(dataDir, runId), null);

  const outside = await fixture(t);
  await symlink(outside.dataDir, join(dataDir, "实验"), "junction");
  await assert.rejects(runExperiment(dataDir, runId, signal), /链接/);
  assert.deepEqual(await readdir(outside.dataDir), []);
});
