import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { Anchor, SourceInfo } from "../../contracts/v0.ts";
import type { PageBlock, PageRef, PageView, Region, SourceRef } from "../../contracts/v02.ts";
import { pdfPixels, renderPdf, selectedQuote } from "./pdf.ts";

type Snapshot = {
  conversationId: string;
  revision: string;
  title: string;
  pages: string[];
  pdf?: true;
};

const safeId = /^[a-zA-Z0-9_-]{1,128}$/;
const legacyReader = Symbol("v0.readPage");

function checkedRegion(region: Region): Region {
  if (!region) throw new Error("请先在页图内框选。");
  const { x, y, width, height } = region;
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 ||
      width <= 0 || height <= 0 || x + width > 1 || y + height > 1) {
    throw new Error("框选范围必须在页图内。");
  }
  return { x, y, width, height };
}

async function extractPages(filePath: string) {
  if (!isAbsolute(filePath)) throw new Error("请从本机选择资料文件。");
  const path = await realpath(filePath).catch(() => {
    throw new Error("找不到所选资料，请重新选择。");
  });
  const title = basename(path);
  const extension = extname(path).toLowerCase();
  if (![".txt", ".md", ".pdf"].includes(extension)) {
    throw new Error("请选择 UTF-8 文本、Markdown 或 PDF。");
  }
  if (/^\.env\./i.test(title) || /[\\/]\.ssh[\\/]/i.test(path) || !(await lstat(path)).isFile()) {
    throw new Error("不能将此文件作为学习资料。");
  }
  const bytes = await readFile(path).catch(() => {
    throw new Error("无法读取所选资料，请检查文件访问权限。");
  });
  let pages: string[];
  if (extension === ".pdf") {
    const { extractText } = await import("unpdf");
    try {
      const pdf = await extractText({ data: new Uint8Array(bytes), verbosity: 0 });
      pages = pdf.text;
    } catch (error) {
      if (error instanceof Error && error.name === "PasswordException") {
        throw new Error("无法打开加密 PDF，请选择无需密码的版本。");
      }
      throw new Error("无法解析 PDF，请检查文件或改用文本版。");
    }
  } else {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (text.includes("\0")) throw new Error();
      pages = text.replace(/\r\n?/g, "\n").split("\f");
    } catch {
      throw new Error("无法读取文本，请将资料另存为 UTF-8 编码。");
    }
  }
  if (extension !== ".pdf" && !pages.some(page => page.trim())) throw new Error("资料中没有可读取的文字。");
  return { title, pages, pdf: extension === ".pdf" ? bytes : undefined };
}

// 在同一目录写完后再发布。link 在目标已存在时失败，不像 rename 会替换用户文件。
async function createFile(path: string, content: string | Uint8Array) {
  const temporary = join(dirname(path), `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: "wx", flush: true, mode: 0o600 });
    await link(temporary, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("文件已存在，未覆盖原有内容。");
    }
    throw new Error("无法保存文件，请检查视差数据目录的权限和可用空间。");
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export class Workspace {
  readonly #root: string;
  readonly #allowed?: (id:string,owner:string,resource:string)=>boolean;

  constructor(dataDir: string,allowed?: (id:string,owner:string,resource:string)=>boolean) {
    this.#root = resolve(dataDir);
    this.#allowed = allowed;
  }

  // 逐层确认后再向下创建，避免已有的目录链接或 Windows 联接点把写入带出工作区。
  async #directory(...names: string[]) {
    let path = this.#root;
    for (const name of names) {
      path = join(path, name);
      await mkdir(path, { recursive: true });
      if (!(await lstat(path)).isDirectory()) throw new Error("工作区不能使用目录链接。");
    }
    return path;
  }

  async bind(conversationId: string, filePath: string, resourceId?: string): Promise<SourceInfo> {
    if (typeof conversationId !== "string" || !safeId.test(conversationId)) throw new Error("无效的会话标识。");
    if (resourceId !== undefined) await this.#snapshot(resourceId, conversationId);
    const { title, pages, pdf } = await extractPages(filePath);
    const id = resourceId ?? randomUUID();
    const revision = randomUUID();
    const directory = await this.#directory("sources");
    // 首版沿用 v0 文件名。后续修订只新增快照，页图也只读该版副本。
    const name = resourceId === undefined ? id : `${id}.${revision}`;
    const snapshot: Snapshot = { conversationId, revision, title, pages };
    if (pdf) {
      await createFile(join(directory, `${id}.${revision}.pdf`), pdf);
      snapshot.pdf = true;
    }
    await createFile(join(directory, `${name}.json`), JSON.stringify(snapshot));
    return { resourceId: id, revision, title, pages: pages.length };
  }

  async #snapshot(ref: SourceRef | string, conversationId: string | typeof legacyReader): Promise<Snapshot> {
    const resourceId = typeof ref === "string" ? ref : ref.resourceId;
    const revision = typeof ref === "string" ? undefined : ref.revision;
    if (typeof resourceId !== "string" || !safeId.test(resourceId)) throw new Error("无效的资料标识。");
    if (typeof ref !== "string" && (typeof revision !== "string" || !safeId.test(revision))) {
      throw new Error("无效的资料版本。");
    }
    const directory = join(this.#root, "sources");
    let snapshot: Snapshot;
    try {
      if (!(await lstat(directory)).isDirectory()) throw new Error();
      let path = join(directory, `${resourceId}.json`);
      if (revision) {
        const version = join(directory, `${resourceId}.${revision}.json`);
        if (await lstat(version).then(stat => stat.isFile(), () => false)) path = version;
      }
      if (!(await lstat(path)).isFile()) throw new Error();
      snapshot = JSON.parse(await readFile(path, "utf8"));
    } catch {
      throw new Error("找不到已绑定的资料，请重新选择。");
    }
    if (conversationId !== legacyReader && !(this.#allowed
        ? this.#allowed(conversationId,snapshot.conversationId,resourceId)
        : snapshot.conversationId === conversationId)) {
      throw new Error("这份资料没有绑定到当前会话。");
    }
    if (revision !== undefined && revision !== snapshot.revision) throw new Error("资料版本与引用不符。");
    return snapshot;
  }

  async blocks(conversationId: string, { resourceId, revision }: SourceRef): Promise<PageBlock[]> {
    const { title, pages } = await this.#snapshot({ resourceId, revision }, conversationId);
    return pages.flatMap((text, index) => text.trim()
      ? [{ resourceId, revision, title, page: index + 1, text }] : []);
  }

  async #page({ resourceId, revision, page }: PageRef, conversationId: string | typeof legacyReader) {
    const snapshot = await this.#snapshot({ resourceId, revision }, conversationId);
    if (!Number.isInteger(page) || page < 1 || page > snapshot.pages.length) {
      throw new Error("页码超出资料范围。");
    }
    return { title: snapshot.title, text: snapshot.pages[page - 1], pdf: snapshot.pdf };
  }

  // Unlike readPage, an empty text layer is a valid result for OCR.
  async pageText(conversationId:string, ref:PageRef) {
    return (await this.#page(ref,conversationId)).text;
  }

  async readPage(resourceId: string, revision: string, page: number, conversationId?:string): Promise<string> {
    const { text } = await this.#page({ resourceId, revision, page }, conversationId??legacyReader);
    if (!text.trim()) throw new Error(`第 ${page} 页没有可提取的文字。`);
    return text;
  }

  async #pdfBytes({ resourceId, revision }: SourceRef, signal?: AbortSignal) {
    const path = join(this.#root, "sources", `${resourceId}.${revision}.pdf`);
    try {
      if (!(await lstat(path)).isFile()) throw new Error();
      return await readFile(path, { signal });
    } catch {
      signal?.throwIfAborted();
      throw new Error("无法读取这个版本的 PDF 快照，请重新导入。");
    }
  }

  async pdfImage(conversationId: string, { resourceId, revision, page }: PageRef, region?: Region, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const ref = { resourceId, revision, page };
    const box = region === undefined ? undefined : checkedRegion(region);
    const { pdf } = await this.#page(ref, conversationId);
    if (!pdf) throw new Error("此版本没有 PDF 页图，请读取文字或重新导入 PDF。");
    const bytes = await this.#pdfBytes(ref, signal);
    const data = await pdfPixels(bytes, page, box, signal);
    signal?.throwIfAborted();
    return data;
  }

  async pageView(conversationId: string, ref: PageRef): Promise<PageView> {
    const { resourceId, revision, page } = ref;
    const { title, text, pdf } = await this.#page(ref, conversationId);
    const view: PageView = { resourceId, revision, page, text, spans: [], status: text.trim() ? "text" : "empty" };
    if (!pdf) {
      if (extname(title).toLowerCase() === ".pdf") view.detail = "旧版只保留了文字，重新导入后可查看新版页图。";
      return view;
    }
    try {
      return await renderPdf(view, await this.#pdfBytes(view));
    } catch {
      return { ...view, status: "failed", detail: "无法显示这个版本的 PDF 页图，请检查快照或重新导入。" };
    }
  }

  async selectRegion(conversationId: string, ref: PageRef, region: Region): Promise<Anchor> {
    const { resourceId, revision, page } = ref;
    const box = checkedRegion(region);
    const view = await this.pageView(conversationId, ref);
    const quote = await selectedQuote(view, box);
    return { resourceId, revision, page, quote, region: box };
  }

  async verify(conversationId: string, anchor: Anchor): Promise<void> {
    const { page, quote, region } = anchor;
    if (region !== undefined) {
      const expected = await this.selectRegion(conversationId, anchor, region);
      if (quote !== expected.quote) throw new Error(`引文与第 ${page} 页框选区域的原文不符。`);
      return;
    }
    const { text } = await this.#page(anchor, conversationId);
    if (typeof quote !== "string" || !quote.trim() || !text.includes(quote)) {
      throw new Error(`引文与第 ${page} 页原文不符，请重新选段。`);
    }
  }

  async saveNote(conversationId: string, turnId: string, markdown: string, source?: Anchor): Promise<string> {
    if (!safeId.test(conversationId)) throw new Error("无效的会话标识。");
    if (!markdown.trim()) throw new Error("手稿正文不能为空。");
    const metadata = [
      "---", "author: 小Z", `created: ${new Date().toISOString()}`,
      `conversationId: ${JSON.stringify(conversationId)}`, `turnId: ${JSON.stringify(turnId)}`,
    ];
    if (source) {
      const { resourceId, revision, page, quote, region } = source;
      await this.verify(conversationId, source);
      const { title } = await this.#snapshot(source, conversationId);
      metadata.push(`source: ${JSON.stringify({ title, resourceId, revision, page, quote, region })}`);
    }
    const directory = await this.#directory("视差手稿", "草稿", `会话-${conversationId}`);
    const filename = `手稿-${safeId.test(turnId) ? turnId : randomUUID()}.md`;
    const path = join(directory, filename);
    await createFile(path, [...metadata, "---", "", markdown, ""].join("\n"));
    return relative(this.#root, path);
  }
}
