import { Parser } from "htmlparser2";
import { getPublicDocument, publicUrl } from "./publicHttp.ts";

type ReadOptions = { signal: AbortSignal; page?: number; offset?: number };
type WebExcerpt = {
  url: string;
  title: string;
  text: string;
  page?: number;
  pages?: number;
  nextOffset?: number;
  pdfUrl?: string;
  detail?: string;
};

const ignored = new Set(["script", "style", "template", "noscript", "iframe", "svg", "nav", "footer", "form"]);
const block = /^(?:article|main|section|p|div|li|h[1-6]|br|tr|pre|blockquote|figure|figcaption|hr|dl|dt|dd)$/;

function extractHtml(source: string, url: URL) {
  let hidden = 0;
  let inTitle = false;
  let inMain = false;
  let title = "";
  let body = "";
  let main = "";
  let pdfUrl: string | undefined;
  const append = (value: string) => {
    body += value;
    if (inMain) main += value;
  };
  new Parser({
    onopentag(name, attributes) {
      if (hidden || ignored.has(name) || "hidden" in attributes || attributes["aria-hidden"] === "true") {
        hidden++;
        return;
      }
      if (name === "title") inTitle = true;
      if (name === "main") inMain = true;
      if (block.test(name)) append("\n");
      if (name === "td" || name === "th") append(" ");
      if (name === "img" && attributes.alt) append(attributes.alt);
      const citation = name === "meta" && attributes.name?.toLowerCase() === "citation_pdf_url";
      const href = citation ? attributes.content : attributes.href;
      // 不能把参考文献中第一个 .pdf 当成当前文章的全文。
      const alternate = name === "link" && attributes.type === "application/pdf" && attributes.rel === "alternate";
      if (href && (citation || (!pdfUrl && alternate))) {
        try {
          pdfUrl = publicUrl(href, url).href;
        } catch {
          // 只给出可继续阅读的链接，不请求页面嵌入的资源。
        }
      }
    },
    ontext(value) {
      if (hidden) return;
      if (inTitle) title += value;
      else append(value);
    },
    onclosetag(name) {
      if (hidden) {
        hidden--;
        return;
      }
      if (name === "title") inTitle = false;
      if (block.test(name)) append("\n");
      if (name === "main") inMain = false;
    },
  }).end(source);
  const text = (main.trim() || body)
    .replace(/[^\S\n]+/g, " ")
    .replace(/(?: ?\n)+ */g, "\n")
    .trim();
  if (!text) throw new Error("未提取到静态正文，页面可能需要浏览器加载。");
  return { text, title: title.replace(/\s+/g, " ").trim(), pdfUrl };
}

async function extractPage(bytes: Buffer, page: number, signal: AbortSignal) {
  const { getDocumentProxy, extractText } = await import("unpdf");
  signal.throwIfAborted();
  const pdf = await getDocumentProxy({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    signal.throwIfAborted();
    const pages = pdf.numPages;
    if (page > pages) throw new Error(`页码超出范围，PDF 共 ${pages} 页。`);
    const { info } = await pdf.getMetadata();
    const title = "Title" in info && typeof info.Title === "string" ? info.Title.trim() : "";
    const { text } = await extractText(pdf, { pages: [page], mergePages: true });
    const detail = text.trim() ? undefined : "该页未提取到文字层，未做 OCR。";
    return { title, page, pages, text, detail };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function readWeb(value: string, options: ReadOptions): Promise<WebExcerpt> {
  const { page = 1, offset = 0 } = options;
  const { signal } = options;
  signal.throwIfAborted();
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error("页码从 1 开始，正文偏移量从 0 开始，均为整数。");
  }
  const { url, bytes, contentType, pdf, html } = await getPublicDocument(value, signal);
  signal.throwIfAborted();
  let document;
  if (pdf) {
    document = await extractPage(bytes, page, signal);
  } else {
    if (page !== 1) throw new Error("非 PDF 原文请按 nextOffset 续读。");
    const charset = /charset\s*=\s*["']?([\w-]+)/i;
    const encoding = contentType.match(charset)?.[1] ||
      (html ? bytes.subarray(0, 1024).toString("latin1").match(charset)?.[1] : undefined);
    const text = new TextDecoder(encoding).decode(bytes);
    if (!text.trim()) throw new Error("原文为空。");
    document = html ? extractHtml(text, url) : { title: "", text };
  }
  signal.throwIfAborted();
  const { text, title } = document;
  if (offset && offset >= text.length) throw new Error("偏移量超过当前原文范围。");
  let end = offset + 12_000;
  if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
  return {
    ...document,
    url: url.href,
    title: title.slice(0, 500) || url.pathname.split("/").pop() || url.hostname,
    text: text.slice(offset, end),
    nextOffset: end < text.length ? end : undefined,
  };
}
