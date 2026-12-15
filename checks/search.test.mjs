import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { retrieve } from "../intelligence/index.ts";
import { PageIndex } from "../services/search/index.ts";

const ref = { resourceId: "paper", revision: "a" };
const newer = { ...ref, revision: "b" };
const page = (source, number, text) => ({ ...source, page: number, text, title: "Study" });

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "parallax-search-"));
  let index = new PageIndex(dir);
  t.after(async () => {
    index.close();
    await rm(dir, { recursive: true, force: true });
  });
  return {
    index,
    reopen() {
      index.close();
      index = new PageIndex(dir);
      return index;
    },
  };
}

test("全文与共现向量复用已存语料：没有中文词面匹配的英文页也交给排序", async t => {
  const { index, reopen } = await fixture(t);
  const bridge = { resourceId: "gloss", revision: "1" };
  await index.put("A", bridge, [page(bridge, 1, "星云中含有 silicate dust。")]);
  await index.put("A", ref, [
    page(ref, 3, "Silicate dust."), page(ref, 7, "Coal deposits."),
  ]);
  const reopened = reopen();
  const query = "星云";
  const sources = [bridge, ref];
  const blocks = await reopened.candidates("A", sources, query);
  const [bilingual, related, noise] = blocks;
  assert.equal(bilingual.lexicalScore, 1);
  assert.equal(related.lexicalScore, 0);
  assert.ok(related.semanticScore > 0.5 && related.semanticScore <= 1);
  assert.equal(noise.semanticScore, 0);
  const { evidence } = retrieve({ query, sources, blocks });
  assert.deepEqual(evidence.map(item => item.anchor.page).sort(), [1, 3]);
  const isolated = await reopened.candidates("A", [ref], query);
  assert.ok(isolated.every(item => item.semanticScore === undefined && !item.lexicalScore));
});

test("只取会话白名单内的版本，原子替换可回滚，旧页与旧词不残留", async t => {
  const { index } = await fixture(t);
  await index.put("A", ref, [page(ref, 1, "Alpha."), page(ref, 2, "Beta.")]);
  await index.put("A", newer, [page(newer, 1, "Revised.")]);
  await index.put("B", ref, [page(ref, 1, "Unrelated.")]);
  assert.deepEqual(await index.candidates("A", [], "Alpha"), []);
  assert.deepEqual(await index.candidates("B", [newer], "Revised"), []);
  await assert.rejects(index.put("A", ref, [page(ref, 1, "Wrong."), page(newer, 2, "Version.")]), /版本/);
  const original = await index.candidates("A", [ref, ref], 'Alpha " OR *');
  assert.deepEqual(original.map(item => item.text), ["Alpha.", "Beta."]);
  assert.ok(original[0].lexicalScore > 0);
  assert.equal(original[1].lexicalScore, 0);
  await index.put("A", ref, [page(ref, 1, "Gamma.")]);
  const result = await index.candidates("A", [ref, newer], "Alpha");
  assert.deepEqual(result.map(item => item.text), ["Gamma.", "Revised."]);
  assert.ok(result.every(item => item.lexicalScore === 0 && item.semanticScore === undefined));
});
