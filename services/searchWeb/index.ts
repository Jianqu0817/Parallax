import { setTimeout as delay } from "node:timers/promises";
import { aborted } from "node:util";
import { DomUtils, parseDocument, parseFeed } from "htmlparser2";
import { searchPapers } from "../praxis/index.ts";

type Result = { title: string; url: string; snippet: string; date?: string };
type SearchOptions = {
  kind: "web" | "papers";
  signal: AbortSignal;
  zai?: { apiKey: string; endpoint: string };
};
type Source = { name: string; request: Promise<Result[]> };
type Entry = { title: string; content?: string };
class SearchFailure extends Error {}

const userAgent = "Parallax/1.1 (https://github.com/Jianqu0817/Parallax)";
const zaiSearch = "https://api.z.ai/api/paas/v4/web_search";
const bigModelSearch = "https://open.bigmodel.cn/api/paas/v4/web_search";

// Keep a single in-flight request and the documented start interval for each public API.
function rateLimited(intervalMs: number, search: (query: string, signal: AbortSignal) => Promise<Result[]>) {
  let previous = Promise.resolve();
  let nextStart = 0;
  return (query: string, signal: AbortSignal) => {
    const request = previous.then(async () => {
      signal.throwIfAborted();
      const wait = nextStart - Date.now();
      if (wait > 0) await delay(wait, undefined, { signal });
      nextStart = Date.now() + intervalMs;
      return search(query, signal);
    });
    previous = request.then(() => {}, () => {});
    // A cancelled turn must not wait for the previous turn's network request.
    return Promise.race([request, aborted(signal, request).then(() => { throw signal.reason; })]);
  };
}

async function get(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { headers: { "User-Agent": userAgent }, signal, redirect: "error" });
  if (!response.ok) throw new SearchFailure("HTTP " + response.status);
  return response;
}

const mwmbl = rateLimited(1000, async (query, signal) => {
  const url = new URL("https://api.mwmbl.org/api/v2/search/");
  url.searchParams.set("q", query);
  const response = await get(url, signal);
  const body = await response.json() as { results: (Entry & { url: string })[] };
  if (!Array.isArray(body.results)) throw new SearchFailure("未返回网页列表");
  return body.results.map(item => ({ title: item.title, url: item.url, snippet: item.content ?? "" }));
});

async function wikipedia(query: string, signal: AbortSignal): Promise<Result[]> {
  const url = new URL("https://zh.wikipedia.org/w/rest.php/v1/search/page");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "3");
  const response = await get(url, signal);
  const body = await response.json() as { pages: { title: string; key: string; excerpt: string }[] };
  if (!Array.isArray(body.pages)) throw new SearchFailure("未返回词条列表");
  return body.pages.map(page => ({
    title: page.title,
    url: "https://zh.wikipedia.org/wiki/" + encodeURIComponent(page.key),
    snippet: DomUtils.textContent(parseDocument(page.excerpt)),
  }));
}

const arxiv = rateLimited(3000, async (query, signal) => {
  const url = new URL("https://export.arxiv.org/api/query");
  const identifier = query.match(/^(?:arxiv:\s*)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i);
  if (identifier) url.searchParams.set("id_list", identifier[1]);
  else url.searchParams.set("search_query", "all:" + query);
  url.searchParams.set("max_results", "5");
  const response = await get(url, signal);
  const feed = parseFeed(await response.text(), { xmlMode: true });
  if (feed?.type !== "atom") throw new SearchFailure("未返回论文列表");
  return feed.items.map(item => {
    // arXiv also reports request errors as Atom entries, with an /api/errors ID.
    if (!item.id?.match(/^https?:\/\/arxiv\.org\/abs\//)) throw new SearchFailure("未返回论文编号");
    return {
      title: item.title ?? "",
      url: item.id.replace(/^http:/, "https:"),
      snippet: item.description ?? "",
      date: item.pubDate?.toISOString().slice(0, 10),
    };
  });
});

const crossref = rateLimited(1000, async (query, signal) => {
  const papers = await searchPapers(query, signal);
  return papers.map(paper => ({
    title: paper.title, url: paper.url, snippet: paper.abstract, date: paper.year?.toString(),
  }));
});

async function paidSearch(query: string, signal: AbortSignal, zai: NonNullable<SearchOptions["zai"]>) {
  if (zai.endpoint !== zaiSearch && zai.endpoint !== bigModelSearch) throw new SearchFailure("不是官方联网搜索地址");
  if (!zai.apiKey.trim()) throw new SearchFailure("缺少搜索密钥");
  const engine = zai.endpoint === zaiSearch
    ? { search_engine: "search-prime" }
    : { search_engine: "search_std", search_intent: false };
  const response = await fetch(zai.endpoint, {
    method: "POST", redirect: "error", signal,
    headers: { Authorization: "Bearer " + zai.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ search_query: query, ...engine }),
  });
  // Do not forward service error bodies, which may include request details.
  if (!response.ok) throw new SearchFailure("HTTP " + response.status);
  const body = await response.json() as { search_result: (Entry & { link: string; publish_date?: string })[] };
  if (!Array.isArray(body.search_result)) throw new SearchFailure("未返回网页列表");
  return body.search_result.map(item => ({
    title: item.title, url: item.link, snippet: item.content ?? "", date: item.publish_date,
  }));
}

function sources(query: string, { kind, signal, zai }: SearchOptions): Source[] {
  if (kind === "papers") return [
    { name: "Crossref", request: crossref(query, signal) },
    { name: "arXiv", request: arxiv(query, signal) },
  ];
  if (zai) return [{
    name: zai.endpoint === bigModelSearch ? "智谱" : "Z.AI",
    request: paidSearch(query, signal, zai),
  }];
  const engines = [{ name: "Mwmbl", request: mwmbl(query, signal) }];
  if (/\p{Script=Han}/u.test(query)) {
    engines.push({ name: "中文维基百科", request: wikipedia(query, signal) });
  }
  return engines;
}

export async function searchWeb(query: string, options: SearchOptions): Promise<{ provider: string; results: Result[] }> {
  options.signal.throwIfAborted();
  if (!query.trim()) throw new Error("请提供公开检索词。");
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(15_000)]);
  const engines = sources(query.trim(), { ...options, signal });
  const batches = await Promise.allSettled(engines.map(engine => engine.request));
  options.signal.throwIfAborted();
  const provider = batches.map((batch, index) => {
    const name = engines[index].name;
    if (batch.status === "fulfilled") return name;
    const reason = batch.reason;
    const detail = reason instanceof SearchFailure ? reason.message :
      reason?.name === "TimeoutError" ? "超时" : "网络请求或响应异常";
    return name + " 检索失败：" + detail;
  }).join(" + ");
  if (batches.every(batch => batch.status === "rejected")) throw new Error(provider);

  // Interleave the original rankings so a DOI and its preprint can both be inspected.
  const lists = batches.map(batch => batch.status === "fulfilled" ? batch.value : []);
  const results: Result[] = [];
  const seen = new Set<string>();
  const maxRank = Math.max(...lists.map(list => list.length));
  for (let rank = 0; rank < maxRank; rank++) {
    for (const list of lists) {
      const item = list[rank];
      if (!item?.title?.trim()) continue;
      const url = URL.parse(item.url);
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      results.push({
        title: item.title.replace(/\s+/g, " ").trim().slice(0, 300),
        url: url.href,
        snippet: item.snippet.replace(/\s+/g, " ").trim().slice(0, 600),
        ...(item.date ? { date: item.date } : {}),
      });
      if (results.length === 10) return { provider, results };
    }
  }
  return { provider, results };
}
