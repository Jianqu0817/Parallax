import test from "node:test";
import assert from "node:assert/strict";
import { comparison } from "../../contracts/v02.examples.ts";
import { retrieve, paragraphs, catalogue, buildCard, proposition } from "../index.ts";

const [a,b] = comparison.blocks;
const [alpha,beta] = comparison.sources;
const noise = { ...a, page: 1, text: "Preface.\n\nRelated work cites Beta." };
const search = (query, blocks, sources = []) => retrieve({ query, blocks, sources });

test("按版本逐篇命中可核对原文；倒序不变；缺一篇不引用转引", () => {
  const blocks = [noise, a, b, { ...b, resourceId: "outside", page: 9 }];
  for (const query of [comparison.query, "Alpha 和 Beta 谁更快？"]) {
    const result = search(query, blocks, comparison.sources);
    assert.deepEqual(search(query, blocks.toReversed(), comparison.sources), result);
    assert.deepEqual(result.evidence.map(e => e.anchor.page).sort(), [3,5]);
    for (const block of [a,b]) {
      const item = result.evidence.find(hit => hit.anchor.resourceId === block.resourceId);
      assert.equal(item.anchor.quote, block.text);
      assert.ok(item.conditions.includes(block === a ? "excludes queueing" : "includes queueing"));
      assert.equal(item.metric, block === a ? "service time" : "end-to-end latency");
    }
    assert.match(result.limitations.join(""), /口径.*硬件/);
    const removed = search(query, [noise, a, { ...b, revision: "old" }], comparison.sources);
    assert.deepEqual(removed.evidence.map(e => e.anchor.page), [3]);
    assert.deepEqual(removed.gaps.map(e => e.resourceId), ["b"]);
  }
});

test("同名独立版本、摘要、无证据；目录不冒充证据", () => {
  const old = { ...a, revision: "old", text: "Abstract\nLatency improved." };
  const result = search("Alpha 的延迟", [old, a, b]);
  assert.equal(result.evidence.length, 2);
  assert.equal(result.gaps[0].revision, "old");
  assert.match(result.limitations.join(""), /版本/);
  assert.equal(search("Alpha 使用哪种光谱仪？", [noise, a]).evidence.length, 0);
  const header = { ...a, text:"Alpha is our method.", lexicalScore:0.25, semanticScore:0.89 };
  assert.equal(search("Alpha 使用哪种光谱仪？", [header], [alpha]).evidence.length, 0);
  assert.equal(search("对流层散射", [a,b]).evidence.length, 0);
  assert.equal(search("排队", [a,a,b], [alpha]).evidence.length, 1);
});

test("缩写展开、跨语言检索、页级索引和余弦排序，弱相关不兜底", () => {
  const first = { ...a, text: "Temporal Frame Buffer (TFB)\n\nRetrieval over past frames." };
  const second = { ...b, text: "A temporal frame buffer stores context." };
  assert.deepEqual(catalogue(first).aliases, [["temporal frame buffer", "tfb"]]);
  assert.ok(search("TFB", [first,second]).evidence.some(e => e.anchor.page === 5));
  assert.equal(search("检索历史画面", [first,second]).evidence[0].anchor.quote, "Retrieval over past frames.");
  const related = { ...second, semanticScore: .81 };
  const low = { ...a, semanticScore: .09 };
  assert.equal(search("如何重访此前看到的场景", [low,related]).evidence[0].anchor.page, 5);
  assert.equal(search("如何重访此前看到的场景", [low,second]).evidence.length, 0);
  assert.equal(search("prior scenes", [{...a,lexicalScore:1}, {...b,lexicalScore:4,semanticScore:.8}]).evidence[0].anchor.page, 5);
});

test("逐字偏移、图表、独立命题和深读范围", () => {
  const text = "图 2. 字形😀\r\n\r\n  Table 2. Throughput 14 items/s.\r\nFigure 3. Throughput by batch size.\n\nLimitations\nNarrow sample.";
  for (const part of paragraphs(text, 15)) assert.equal(text.slice(part.start,part.end), part.quote);
  const source = { ...beta, title: "Beta", pages: 5 };
  const blocks = [{ ...b, text }, a, {...b, revision:"other"}];
  const hits = search("吞吐量", blocks, [beta]);
  assert.deepEqual(hits.evidence.map(item => item.kind).sort(), ["figure","table"]);
  const card = buildCard({ source, blocks, depth:"deep" });
  assert.ok(card.evidence.every(item => text.includes(item.anchor.quote) && item.anchor.revision === beta.revision));
  assert.ok(card.evidence.some(item => item.reason.includes("限制")));
  assert.match(card.limitations.join(""), /1\/5/);
  assert.equal(proposition(hits.evidence[0]).statement, hits.evidence[0].anchor.quote);
});

test("从获准材料提取新双语别名，保留表头、行值和脚注，不把页眉当作正文", () => {
  const title = "Field Lab";
  const pages = [
    "Field Lab\nAbstract: 摘要内容。\n\n1 Introduction\nMotivation.",
    "双折射（birefringence）",
    "Table 7. Birefringence by material\n| Medium | Measured |\n| glass | 0.003 |\n* under stress.",
    "Field Lab",
    "Table 70. Costs.",
  ];
  const blocks = pages.map((text,i) => ({...a,title,page:i+1,text,lexicalScore:i===3?.8:0}));
  const result = search("Field Lab 双折射测量值",blocks,[alpha]);
  assert.equal(result.evidence[0].anchor.quote,pages[2]);
  assert.equal(result.evidence[0].kind,"table");
  assert.ok(!result.evidence.some(item => item.anchor.page === 4));
  assert.deepEqual(search("表 7",blocks.map(block=>({...block,lexicalScore:0}))).evidence.map(e=>e.anchor.page), [3]);
  const card = buildCard({source:{...alpha,title,pages:5},blocks,depth:"deep"});
  assert.ok(card.evidence.some(item=>item.kind==="abstract"));
});
