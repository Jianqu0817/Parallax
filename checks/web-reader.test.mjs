import assert from "node:assert/strict";
import test from "node:test";
import dns from "node:dns";
import https from "node:https";
import { PassThrough, Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { readWeb } from "../services/webReader/index.ts";
import { pdfFixture } from "./pdf.mjs";

const url = "https://example.com/paper";
const signal = new AbortController().signal;

function responses(t, ...replies) {
  return t.mock.method(https, "get", (_url, _options, receive) => {
    const { body = "", statusCode = 200, headers } = replies.shift();
    const response = body instanceof PassThrough ? body : Readable.from([Buffer.from(body)]);
    receive(Object.assign(response, { statusCode, headers }));
    return response;
  });
}

test("按最终网址解析论文链接，不带身份、不运行脚本、不把参考文献误当全文", async t => {
  const get = responses(t, {
    statusCode: 302, headers: { location: "https://example.org/abs/1", "set-cookie": "unused" },
  }, {
    headers: { "content-type": "text/html; charset=utf-8" },
    body: `<title>甲 &amp; 乙</title><meta name="citation_pdf_url" content="/pdf/1">
      <nav>导航</nav><main><script>ignored()</script><p>结果：<b>A</b> &lt; B。</p>
      <span hidden>隐藏</span><a href="other.pdf">参考</a></main><footer>页脚</footer>`,
  });
  const result = await readWeb(url, { signal });
  assert.equal(result.title, "甲 & 乙");
  assert.equal(result.url, "https://example.org/abs/1");
  assert.equal(result.pdfUrl, "https://example.org/pdf/1");
  assert.equal(result.text, "结果：A < B。\n参考");
  assert.equal(get.mock.callCount(), 2);
  for (const { arguments: [, options] } of get.mock.calls) {
    assert.equal(options.rejectUnauthorized, true);
    assert.deepEqual(Object.keys(options.headers).sort(), ["Accept-Encoding", "User-Agent"]);
  }
});

test("未出站就拒绝非公开、带认证的链接；逐跳阻止越界和降级", async t => {
  const unsafe = [
    "file:///text", "https://127.1/", "https://[::ffff:127.0.0.1]/", "https://foo.local/",
    "https://foo.home.arpa/", "https://intranet/", "https://example.org:8443/",
    "https://user:pass@example.com/", url + "?access_token=hidden",
  ];
  const get = responses(t,
    { statusCode: 302, headers: { location: "//localhost/" } },
    { statusCode: 301, headers: { location: "http://example.org/" } },
  );
  for (const value of unsafe) await assert.rejects(readWeb(value, { signal }), /公开|身份/);
  assert.equal(get.mock.callCount(), 0);
  await assert.rejects(readWeb(url, { signal }), /公开/);
  await assert.rejects(readWeb(url, { signal }), /降级/);
  assert.equal(get.mock.callCount(), 2);
});

test("DNS 返回地址由套接字直接使用，公私混合结果整组拒绝", async t => {
  const get = responses(t, { headers: { "content-type": "text/plain" }, body: "ok" });
  await readWeb(url, { signal });
  const { lookup } = get.mock.calls[0].arguments[1];
  const records = [{ address: "1.1.1.1", family: 4 }];
  t.mock.method(dns, "lookup", (_name, _options, done) => done(null, records));
  lookup("example.com", { all: true }, (error, result) => {
    assert.ifError(error);
    assert.deepEqual(result, records);
  });
  for (const address of ["127.0.0.1", "169.254.169.254", "10.1.2.3", "::1", "fc00::1", "::ffff:a00:1"]) {
    records[1] = { address, family: address.includes(":") ? 6 : 4 };
    lookup("example.com", { all: true }, error => assert.match(error.message, /内部/));
  }
});

test("纯文本按偏移量续读，不拆开跨边界的字符", async t => {
  const text = "文".repeat(11999) + "🌊后续";
  const reply = { headers: { "content-type": "text/plain", "content-encoding": "gzip" }, body: gzipSync(text) };
  responses(t, reply, reply);
  const start = await readWeb(url, { signal });
  const end = await readWeb(url, { signal, offset: start.nextOffset });
  assert.equal(end.text, "🌊后续");
  assert.equal(start.text + end.text, text);
  assert.equal(end.nextOffset, undefined);
});

test("PDF 只返回指定页，区分无文字与超出页码", async t => {
  const reply = { headers: { "content-type": "application/pdf" }, body: pdfFixture(["First", "Second", ""]) };
  responses(t, reply, reply, reply);
  const second = await readWeb(url, { signal, page: 2 });
  assert.equal(second.text, "Second");
  assert.equal(second.page, 2);
  assert.equal(second.pages, 3);
  const blank = await readWeb(url, { signal, page: 3 });
  assert.equal(blank.text, "");
  assert.match(blank.detail, /未提取/);
  await assert.rejects(readWeb(url, { signal, page: 4 }), /共 3 页/);
});

test("取消读取时中断响应流；压缩后的内容仍受解压上限约束", async t => {
  const body = new PassThrough();
  const headers = { "content-type": "text/plain" };
  responses(t, { headers, body }, {
    headers: { ...headers, "content-encoding": "gzip" }, body: gzipSync(Buffer.alloc(4 * 1024 * 1024 + 1)),
  });
  const controller = new AbortController();
  const pending = readWeb(url, { signal: controller.signal });
  setImmediate(() => controller.abort());
  await assert.rejects(pending, { name: "AbortError" });
  assert.ok(body.destroyed);
  await assert.rejects(readWeb(url, { signal }), /超过/);
});
