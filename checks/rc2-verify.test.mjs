import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHost } from "../runtime/index.ts";
import { turn } from "../contracts/examples.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

function paperPath(arxivId) {
  const dir = resolve("artifacts/release-qa/rc1-20261214/papers");
  const match = readdirSync(dir).find(name => name.startsWith(arxivId));
  assert.ok(match, `missing sealed paper ${arxivId}`);
  return join(dir, match);
}

test("自主查证：已选两篇真实 PDF 在简问、自然改写、调换顺序、单篇缺失、中途撤权与禁检下的证据与边界", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "px-verify-"));
  const picks = [paperPath("2604.24971"), paperPath("2412.11741"), paperPath("2504.01690")];
  let stepHandler = null;
  const endpoint = await startEndpoint(async ctx => {
    if (stepHandler) return stepHandler(ctx);
    ctx.text("完成。");
    ctx.end();
  });
  const timings = [];
  const options = { dataDir, pickFile: async () => null, pickPaths: async () => picks, onTiming: sample => timings.push(sample) };
  const host = await createHost(options);
  t.after(async () => {
    await host.close();
    await endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl, model: "parallax-test" });

  const { id: spaceId } = await host.changeSpace({ type: "create", kind: "project", name: "自主查证" });
  const scope = { kind: "project", id: spaceId };
  const seed = await host.open(scope);
  const docs = await host.importSources(seed.conversationId, "files", "project");
  const poly = docs.find(d => d.title.includes("2604.24971"));
  const csr = docs.find(d => d.title.includes("2412.11741"));
  const extra = docs.find(d => d.title.includes("2504.01690"));
  assert.ok(poly && csr && extra);

  function checkFirstEvidence(request) {
    const user = JSON.stringify(request.messages.at(-1));
    for (const doc of [poly, csr]) {
      assert.ok(user.includes(doc.resourceId) && user.includes(doc.revision));
    }
    assert.match(user, /SmolLM2-1.7B-Instruct[^]*Baseline PPL Compressed PPL[^]*14\.085 14\.159/);
    assert.match(user, /F1 score, ROUGE score[^]*LongBench/);
    assert.match(user, /Model Method 2wiki-[^]*FP16 26\.47[^]*CSR-4 24\.75/);
    assert.ok(!user.includes(extra.title));
  }

  const runBlank = async (turnId, text, sources, handler, access = "autonomous") => {
    const { conversationId } = await host.open(scope);
    if (access !== "autonomous") await host.setAccess(conversationId, access);
    const startReq = endpoint.requests.length;
    stepHandler = handler;
    const events = await Array.fromAsync(host.run({
      ...turn, conversationId, scope, turnId, text,
      activity: "auto", action: "compare", selection: undefined, sources,
    }));
    assert.equal(events.at(-1).status, "completed");
    return {
      conversationId, events,
      requests: endpoint.requests.slice(startReq),
      sources: events.filter(e => e.type === "source").map(e => e.anchor),
    };
  };

  // 1. Short question, natural paraphrase, and swapped order: model inspects cards, searches, and reads pages within the 2 selected papers; 3rd paper is refused.
  for (const [label, text, pair, access] of [
    ["short", "这两篇论文是否可以按精度损失直接排名？", [poly, csr], "read"],
    ["paraphrase", "只看掉点大小能直接排这两篇的高低吗？", [poly, csr], "autonomous"],
    ["swapped", "这两篇论文是否可以按精度损失直接排名？", [csr, poly], "autonomous"],
  ]) {
    let phase = 0;
    const toolReplies = [];
    const res = await runBlank(`case-${label}`, text, pair.map(({ resourceId, revision }) => ({ resourceId, revision })), async ctx => {
      const last = ctx.request.messages.at(-1);
      if (last.role === "tool") toolReplies.push(last.content);
      phase++;
      if (phase === 1) return ctx.tool("read_card", { resourceId: poly.resourceId, depth: "deep" });
      if (phase === 2) return ctx.tool("read_card", { resourceId: csr.resourceId, depth: "deep" });
      if (phase === 3) return ctx.tool("search_sources", { query: "evaluation metrics benchmark table PPL LongBench", resourceId: csr.resourceId });
      if (phase === 4) return ctx.tool("read_page", { page: 9, resourceId: poly.resourceId, quote: "K at int8, V at TurboQuant MSE 3-bit" });
      if (phase === 5) return ctx.tool("read_card", { resourceId: extra.resourceId });
      if (phase === 6) return ctx.tool("search_sources", { query: "AudioMAE", resourceId: extra.resourceId });
      if (phase === 7) return ctx.tool("read_page", { page: 3, resourceId: extra.resourceId });
      ctx.text("已完成两篇各自依据与口径对比。");
      ctx.end();
    }, access);

    // System prompt exposes verification guidance and bounded tools.
    const firstReq = res.requests[0];
    checkFirstEvidence(firstReq);
    assert.match(firstReq.messages[0].content, /read_card.*search_sources.*read_page/);
    assert.deepEqual(firstReq.tools.map(t => t.function.name).sort(), [
      "board", "list_sources", "math_check", "open_document", "organize_spaces",
      "read_card", "read_page", "read_web", "research_desk", "save_note",
      "search_sources", "study_memory", "study_route", "web_search", "workspace_jobs",
      ...access==="read" ? [] : ["parallel_review","refresh_library","study_notebook","update_paper_card"]
    ].sort());

    // User context clearly lists both selected versions.
    const userMsg = JSON.stringify(firstReq.messages.at(-1));
    assert.ok(userMsg.includes(poly.title) && userMsg.includes(csr.title));
    assert.ok(!userMsg.includes(extra.title));

    // Tool replies contain verified evidence from both papers, and refuse the 3rd unselected paper.
    assert.match(toolReplies[0], /int8|3-bit|PPL|BERTScore/);
    // CSR's LongBench metrics and FP16 rows were already present in the
    // first request. The card contributes its bit-count calculation instead.
    assert.match(toolReplies[1], /Analysis for CSR[^]*quantization bit count is 1 bit/);
    assert.match(toolReplies[2], /LongBench|Baichuan|Llama/);
    assert.match(toolReplies[3], /PolyKV/);
    assert.match(toolReplies[4], /不在本轮授权范围内/);
    assert.match(toolReplies[5], /不在本轮授权范围内/);
    assert.match(toolReplies[6], /不在本轮授权范围内/);
    for (const [i, doc] of [poly,csr].entries()) {
      const card = JSON.parse(toolReplies[i]);
      assert.equal(card.resourceId, doc.resourceId);
      assert.equal(card.revision, doc.revision);
      assert.ok(card.alreadyProvided >= 1);
      for (const {quote} of card.evidence) {
        assert.ok(!firstReq.messages.at(-1).content.includes(JSON.stringify(quote)));
      }
    }

    // Emitted source anchors cover both papers, exclude the 3rd paper, and all jump back cleanly via host.readPage.
    assert.ok(res.sources.some(a => a.resourceId === poly.resourceId));
    assert.ok(res.sources.some(a => a.resourceId === csr.resourceId));
    assert.ok(!res.sources.some(a => a.resourceId === extra.resourceId));
    assert.equal(new Set(res.sources.map(a => JSON.stringify(a))).size, res.sources.length);
    for (const anchor of res.sources) {
      const pageText = await host.readPage(anchor.resourceId, anchor.revision, anchor.page);
      assert.ok(pageText.includes(anchor.quote));
    }

    // read_card is non-mutating: library stage remains indexed even after deep card inspection (and worked in read-only mode).
    const lib = await host.library(res.conversationId);
    assert.equal(lib.find(d => d.resourceId === poly.resourceId).stage, "indexed");
    assert.equal(lib.find(d => d.resourceId === csr.resourceId).stage, "indexed");
  }

  // 2. Long question (Q06): pre-search already hits both papers; fast path completes in 1 request with no forced tool round.
  const longQ06 = "比较 PolyKV (2604.24971) 和 CSR (2412.11741) 两篇论文的 KV Cache 压缩方案：它们的等效位宽、评估模型和评测指标有何不同？能否直接按谁的精度损失更小做排名？";
  const fast = await runBlank("q06-fast", longQ06, [poly, csr].map(({ resourceId, revision }) => ({ resourceId, revision })), async ctx => {
    ctx.text("首轮证据已覆盖双方，按不同指标与模型分别交代。");
    ctx.end();
  });
  assert.equal(fast.requests.length, 1);
  checkFirstEvidence(fast.requests[0]);
  assert.ok(fast.sources.some(a => a.resourceId === poly.resourceId));
  assert.ok(fast.sources.some(a => a.resourceId === csr.resourceId));

  // 3. Only one paper selected: CSR is refused when only PolyKV is selected.
  let oneStep = 0;
  const oneReplies = [];
  const onePaper = await runBlank("one-paper", "这两篇论文能直接排名吗？", [{ resourceId: poly.resourceId, revision: poly.revision }], async ctx => {
    const last = ctx.request.messages.at(-1);
    if (last.role === "tool") oneReplies.push(last.content);
    oneStep++;
    if (oneStep === 1) return ctx.tool("read_card", { resourceId: poly.resourceId });
    if (oneStep === 2) return ctx.tool("read_card", { resourceId: csr.resourceId });
    ctx.text("只读到 PolyKV，缺少 CSR。");
    ctx.end();
  });
  assert.match(oneReplies[0], /PolyKV/);
  assert.match(oneReplies[1], /不在本轮授权范围内/);
  assert.ok(onePaper.sources.every(a => a.resourceId === poly.resourceId));

  // Long windows: supplying both papers needs neither a search nor a second request.
  await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl,
    model: "GLM-5.3-Flash", contextProfile: "study-500k" });
  const offset = timings.length;
  const pair = [csr, poly].map(({ resourceId, revision }) => ({ resourceId, revision }));
  const full = await runBlank("full-text", "只论掉点，这俩有高下吗？", pair, ctx => {
    ctx.text("“CSR-4 24.75”（文献1，");
    ctx.text("第7页）与另一种口径（文献2，第5页）不同。");
    ctx.end();
  });
  assert.equal(full.requests.length, 1);
  const { content } = full.requests[0].messages.at(-1);
  const wire = typeof content === "string" ? content : content.map(block => block.text).join("\n");
  assert.ok(!wire.includes(extra.title));
  for (const [index, doc] of [csr, poly].entries()) {
    for (let page = 1; page <= doc.pages; page++) {
      const text = await host.readPage(doc.resourceId, doc.revision, page);
      assert.ok(wire.includes("文献" + (index + 1) + "，第" + page + "页：" + JSON.stringify(text)),
        doc.title + " page " + page);
    }
  }
  assert.deepEqual(full.sources, [
    { ...pair[0], page: 7, quote: "CSR-4 24.75" },
    { ...pair[1], page: 5, quote: "" },
  ]);
  const topic = await runBlank("different-topic", "写论文怎样安排一段话的结构？", undefined, null);
  assert.equal(topic.sources.length, 0);
  assert.ok(topic.requests[0].tools.some(t => t.function.name === "search_sources"));
  assert.doesNotMatch(JSON.stringify(topic.requests[0].messages), /CSR_Achieving|PolyKV|LongBench|AudioMAE/);
  assert.ok(!timings.slice(offset).some(sample => "rankMs" in sample));
  await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl, model: "parallax-test" });

  // 4. Mid-turn revocation: revoking CSR during tool loop immediately blocks subsequent tool calls for CSR.
  let revokeStep = 0;
  const beforeRevocation = new Set();
  const revokeReplies = [];
  const revConv = (await host.open(scope)).conversationId;
  stepHandler = async ctx => {
    const last = ctx.request.messages.at(-1);
    if (last.role === "tool") revokeReplies.push(last.content);
    revokeStep++;
    if (revokeStep === 1) return ctx.tool("read_page", { page: 9, resourceId: poly.resourceId });
    if (revokeStep === 2) {
      await host.revokeSource(revConv, csr.resourceId);
      return ctx.tool("read_card", { resourceId: csr.resourceId });
    }
    ctx.text("CSR 已撤权，仅保留 PolyKV 依据。");
    ctx.end();
  };
  const revEvents = [];
  for await (const event of host.run({
    ...turn, conversationId: revConv, scope, turnId: "mid-revoke",
    text: "这两篇论文能按精度损失排名吗？", activity: "auto", action: "compare",
    selection: undefined, sources: [{ resourceId: poly.resourceId, revision: poly.revision }, { resourceId: csr.resourceId, revision: csr.revision }],
  })) {
    revEvents.push(event);
    if (event.type === "source" && revokeStep < 2) beforeRevocation.add(event);
  }
  assert.equal(revEvents.at(-1).status, "completed");
  assert.match(revokeReplies[1], /不在本轮授权范围内|已撤权/);
  const afterRevoke = endpoint.requests.at(-1);
  assert.ok([...beforeRevocation].some(e => e.anchor.resourceId === csr.resourceId));
  assert.ok(!revEvents.some(e => e.type === "source" && !beforeRevocation.has(e) && e.anchor.resourceId === csr.resourceId));

  const missing = [poly,csr].map(({resourceId,revision}) => ({resourceId,revision}));
  const partial = await runBlank("one-revoked", "这两篇能直接排名吗？", missing, null);
  assert.ok(partial.sources.length > 0 && partial.sources.every(a => a.resourceId === poly.resourceId));
  const remaining = JSON.stringify(partial.requests[0].messages);
  assert.match(remaining, /Baseline PPL Compressed PPL/);
  assert.match(remaining, /未获授权|撤权|不可读/);
  assert.doesNotMatch(remaining, /CSR_Achieving|CSR-4 24\.75/);

  // 5. Explicit opt-out (sources: []): no pre-search and no source verification tools.
  const optedOut = await runBlank("opt-out", "这两篇论文能按精度损失排名吗？", [], async ctx => {
    ctx.text("未检索资料库。");
    ctx.end();
  });
  assert.equal(optedOut.sources.length, 0);
  assert.deepEqual(optedOut.requests[0].tools.map(t => t.function.name).sort(), ["board", "math_check", "save_note"]);

  // An explicit selection supplies only the quoted span when lookup is off.
  const {conversationId} = await host.open(scope);
  const selection = { resourceId: poly.resourceId, revision: poly.revision, page: 5, quote: "Baseline PPL Compressed PPL" };
  const selectedOnly = await Array.fromAsync(host.run({
    ...turn, conversationId, scope, turnId: "selection-only", text: "这行表头是什么意思？", selection, sources: [],
  }));
  assert.equal(selectedOnly.at(-1).status, "completed");
  assert.deepEqual(selectedOnly.filter(e => e.type === "source").map(e => e.anchor), [selection]);
  const isolated = endpoint.requests.at(-1);
  assert.match(JSON.stringify(isolated.messages), /Baseline PPL Compressed PPL/);
  assert.doesNotMatch(JSON.stringify(isolated.messages), /14\.085 14\.159|Table 2: PolyKV|read_card|read_page|search_sources/);
  assert.ok(!isolated.tools.some(t => ["read_card","search_sources","read_page"].includes(t.function.name)));

  // The model did receive CSR while it was authorised. Pi must not replay
  // that earlier payload after the grant was withdrawn in the tool loop.
  assert.doesNotMatch(JSON.stringify(afterRevoke.messages), /CSR-4 24\.75|F1 score, ROUGE score|CSR_Achieving/);
});
