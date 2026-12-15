import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { searchWeb } from "../services/searchWeb/index.ts";

const signal = new AbortController().signal;
const zai = { endpoint: "https://api.z.ai/api/paas/v4/web_search", apiKey: randomUUID() };

test("免费中文检索同时查网页和词条，去除高亮标记、重复地址和非网页链接", async t => {
  const query = "神经网络 & 反向传播";
  const origins = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.searchParams.get("q"), query);
    assert.equal(options.redirect, "error");
    assert.equal(new Headers(options.headers).has("authorization"), false);
    origins.push(url.origin);
    if (url.hostname === "zh.wikipedia.org") {
      return Response.json({ pages: [{ key: "算法", title: "算法", excerpt: '<span class="searchmatch">神经网络</span> &amp; 反向传播' }] });
    }
    return Response.json({ results: [
      { title: "原始网页", url: "https://example.org", content: "正文摘要" },
      { title: "重复", url: "https://example.org/" },
      { title: "本地", url: "file:///private" },
    ] });
  });
  const { provider, results } = await searchWeb(query, { kind: "web", signal });
  assert.deepEqual(origins.sort(), ["https://api.mwmbl.org", "https://zh.wikipedia.org"]);
  assert.equal(provider, "Mwmbl + 中文维基百科");
  assert.deepEqual(results.map(item => item.snippet), ["正文摘要", "神经网络 & 反向传播"]);
});

test("论文只走公开题录，保留 arXiv 版本和摘要，并明确另一路失败", async t => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new Headers(options.headers).has("authorization"), false);
    if (url.hostname === "api.crossref.org") return new Response(null, { status: 503 });
    assert.equal(url.hostname, "export.arxiv.org");
    assert.equal(url.searchParams.get("id_list"), "2309.06180v1");
    return new Response(`<feed xmlns="http://www.w3.org/2005/Atom"><entry>
      <id>http://arxiv.org/abs/2309.06180v1</id><title>Example</title>
      <summary>Terms A &amp; B</summary><published>2023-09-12T12:50:04Z</published>
    </entry></feed>`);
  });
  const { provider, results } = await searchWeb("arXiv:2309.06180v1", { kind: "papers", signal, zai });
  assert.match(provider, /Crossref 检索失败.*arXiv/);
  assert.deepEqual(results, [{
    title: "Example", url: "https://arxiv.org/abs/2309.06180v1", snippet: "Terms A & B", date: "2023-09-12",
  }]);
});

test("付费检索仅向选定的官方端点 POST，失败不切换服务，不回显响应中的密钥", async t => {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, auth: request.headers.authorization, payload: JSON.parse(body) });
    response.setHeader("Content-Type", "application/json");
    if (requests.length > 1) {
      response.writeHead(401);
      response.end(JSON.stringify({ message: request.headers.authorization }));
      return;
    }
    response.end(JSON.stringify({
      search_result: [{ title: "Example", content: "摘要", link: "https://example.org/", publish_date: "2026-01-02" }],
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const send = globalThis.fetch;
  const calls = [];
  t.mock.method(globalThis, "fetch", (endpoint, options) => {
    calls.push(endpoint);
    assert.equal(options.redirect, "error");
    return send("http://127.0.0.1:" + server.address().port, options);
  });
  const options = { kind: "web", signal, zai };
  const result = await searchWeb("公开问题", options);
  assert.deepEqual(result, { provider: "Z.AI", results: [
    { title: "Example", snippet: "摘要", url: "https://example.org/", date: "2026-01-02" },
  ] });
  assert.deepEqual(requests[0], {
    method: "POST", auth: "Bearer " + zai.apiKey, payload: { search_engine: "search-prime", search_query: "公开问题" },
  });
  const endpoint = "https://open.bigmodel.cn/api/paas/v4/web_search";
  await assert.rejects(searchWeb("另一个问题", { ...options, zai: { ...zai, endpoint } }),
    { message: "智谱 检索失败：HTTP 401" });
  assert.equal(requests[1].payload.search_engine, "search_std");
  await assert.rejects(searchWeb("不发往第三方", { ...options, zai: { ...zai, endpoint: "https://example.org/" } }), /官方/);
  assert.deepEqual(calls, [zai.endpoint, endpoint]);
});

test("取消中止在途检索，不把取消解释为空结果", async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", (_url, options) => new Promise((_, reject) => {
    options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    controller.abort();
  }));
  await assert.rejects(searchWeb("公开检索", { kind: "web", signal: controller.signal, zai }), { name: "AbortError" });
});

test("公开端点实测：英文网页、中文词条与 PagedAttention 两种题录", {
  skip: process.env.PARALLAX_CHECK_WEB_SEARCH !== "1",
}, async () => {
  const web = await searchWeb("python tutorial", { kind: "web", signal });
  assert.ok(web.results.some(item => new URL(item.url).hostname === "docs.python.org"));
  const zh = await searchWeb("神经网络 反向传播", { kind: "web", signal });
  assert.ok(zh.results.some(item => item.title.includes("反向传播")));
  const papers = await searchWeb("Efficient Memory Management for Large Language Model Serving with PagedAttention", {
    kind: "papers", signal,
  });
  assert.ok(papers.results.some(item => item.url === "https://doi.org/10.1145/3600006.3613165"));
  assert.ok(papers.results.some(item => item.url.startsWith("https://arxiv.org/abs/2309.06180")));
});
