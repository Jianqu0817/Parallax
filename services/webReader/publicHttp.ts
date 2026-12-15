import dns from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import ipaddr from "ipaddr.js";
import { parse } from "tldts";

const privateParameter = /^(?:access[_-]?token|token|api[_-]?key|key|auth|authorization|password|secret|signature|sig|session(?:id)?|x-(?:amz|goog)-.+)$/i;

export function publicUrl(value: string, base?: URL) {
  const url = URL.parse(value, base);
  if (!url || !["https:", "http:"].includes(url.protocol) || url.port ||
      (base?.protocol === "https:" && url.protocol !== "https:")) {
    throw new Error("仅支持标准端口的公开 HTTP(S) 链接，不允许从 HTTPS 降级。");
  }
  if (url.username || url.password || [...url.searchParams.keys()].some(key => privateParameter.test(key))) {
    throw new Error("不能读取带身份凭据或访问令牌的链接。");
  }
  const host = parse(url.hostname, { extractHostname: false });
  if (!host.isIcann || !host.domain || host.isIp || /\.arpa\.?$/.test(url.hostname)) {
    throw new Error("只可读取公开域名，不接受 IP 地址或内部主机名。");
  }
  url.hash = "";
  return url;
}

// 直接给 socket 经检查的解析结果，不在检查后重新查 DNS。整组地址都要符合要求。
function publicLookup(secure: boolean): LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { all: true }, (error, addresses) => {
      if (error || !addresses.length) return callback(new Error("未能解析公开域名。"), "");
      const allowed = addresses.every(({ address }) => {
        // 系统 DNS 代理可能映射至 mihomo 默认虚拟网段；仅接受已验证公开域名的
        // HTTPS，TLS 必须校验原始主机名，不能用 IP 字面量、非标准端口或明文访问。
        if (secure && address.startsWith("198.18.")) return true;
        const ip = ipaddr.parse(address);
        return ip.range() === "unicast" && (ip.kind() === "ipv4" || /^[23]/.test(address));
      });
      if (!allowed) return callback(new Error("目标解析到内部或保留地址，已停止读取。"), "");
      if (options.all) callback(null, addresses);
      else callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

function request(url: URL, signal: AbortSignal) {
  const secure = url.protocol === "https:";
  const client = secure ? https : http;
  return new Promise<IncomingMessage>((resolve, reject) => {
    client.get(url, {
      agent: false,
      lookup: publicLookup(secure),
      rejectUnauthorized: true,
      signal,
      headers: { "User-Agent": "Parallax", "Accept-Encoding": "gzip" },
    }, resolve).on("error", reject);
  });
}

async function readBytes(response: IncomingMessage, maxBytes: number, signal: AbortSignal, progress: () => void) {
  const encoding = response.headers["content-encoding"]?.toLowerCase();
  const tooLarge = new Error(`原文超过单次读取上限 ${maxBytes / 1024 / 1024} MiB。`);
  if (Number(response.headers["content-length"]) > maxBytes) throw tooLarge;
  if (encoding && encoding !== "identity" && encoding !== "gzip") {
    throw new Error("网页压缩格式不支持。");
  }
  const chunks: Buffer[] = [];
  let received = 0;
  let decoded = 0;
  response.on("data", chunk => {
    progress();
    received += chunk.length;
    if (received > maxBytes) response.destroy(tooLarge);
  });
  const sink = new Writable({
    write(chunk, _encoding, done) {
      decoded += chunk.length;
      if (decoded > maxBytes) return done(tooLarge);
      chunks.push(chunk);
      done();
    },
  });
  if (encoding === "gzip") await pipeline(response, createGunzip(), sink, { signal });
  else await pipeline(response, sink, { signal });
  return Buffer.concat(chunks);
}

export async function getPublicDocument(value: string, parent: AbortSignal) {
  const idle = new AbortController();
  const deadline = AbortSignal.timeout(300_000);
  const signal = AbortSignal.any([parent, idle.signal, deadline]);
  const timer = setTimeout(() => idle.abort(), 30_000);
  try {
    return await download(value, signal, () => timer.refresh());
  } catch (error) {
    parent.throwIfAborted();
    if (idle.signal.aborted) throw new Error("网站连续 30 秒没有返回数据，未读完原文。");
    if (deadline.aborted) throw new Error("原文下载超过 5 分钟，可先下载到本地再阅读。");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function download(value: string, signal: AbortSignal, progress: () => void) {
  let url = publicUrl(value);
  for (let hop = 0; hop <= 5; hop++) {
    signal.throwIfAborted();
    const response = await request(url, signal);
    progress();
    try {
      const status = response.statusCode!;
      const { location, "content-type": contentType = "" } = response.headers;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        url = publicUrl(location, url);
        continue;
      }
      if (status !== 200) throw new Error("网站未返回完整原文，HTTP " + status);
      const type = contentType.split(";")[0].trim().toLowerCase();
      const pdf = type === "application/pdf" || type === "application/octet-stream";
      const html = type === "text/html" || type === "application/xhtml+xml";
      if (!pdf && !html && type !== "text/plain" && type !== "text/markdown") {
        throw new Error("链接不是可读取的网页、纯文本或 PDF。");
      }
      const bytes = await readBytes(response, (pdf ? 24 : 4) * 1024 * 1024, signal, progress);
      if (pdf && !bytes.subarray(0, 1024).includes("%PDF-")) throw new Error("未识别出 PDF 文件。");
      return { url, bytes, contentType, html, pdf };
    } finally {
      response.destroy();
    }
  }
  throw new Error("网站重定向超过 5 次，已停止读取。");
}
