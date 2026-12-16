import { constants } from "node:fs";
import { access, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { decodeText, fileIO, workspaceText } from "./io.ts";
import { inside, note, openScope, type Root } from "./scope.ts";

type Page = { offset?: number; limit?: number };
type Entry = { name: string; kind: "file" | "directory" };
export type TurnFiles = Awaited<ReturnType<typeof openTurnFiles>>;

function page(total: number, options: Page, maximum: number) {
  const { offset = 0, limit = maximum } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("offset 从 0 开始，limit 应为正整数。");
  }
  const end = Math.min(total, offset + Math.min(maximum, limit));
  return { offset, end, nextOffset: end < total ? end : undefined };
}

export async function openTurnFiles(text: string, signal: AbortSignal,
  options: { protectedRoots?: readonly string[]; workspace?: string } = {}) {
  const { roots, issues, locate, inspect, visible } = await openScope(text, signal, options.protectedRoots ?? [], options.workspace);
  const workspace = options.workspace === undefined ? undefined : roots[0].path;

  const { read, publish } = fileIO(inspect, signal);

  function inWorkspace(input: string) {
    return !!workspace && inside(workspace, locate(input));
  }

  async function resolvePath(input: string, kind: "directory" | "file" | "either") {
    const path = locate(input, kind === "directory");
    const stat = await inspect(path);
    if (!stat) throw new Error("未找到指定的文件或文件夹。");
    if (kind === "file" && !stat.isFile()) throw new Error("请指定文件。");
    if (kind === "directory" && !stat.isDirectory()) throw new Error("请指定文件夹。");
    if (stat.isDirectory()) locate(path, true); // a file grant cannot become a directory grant
    signal.throwIfAborted();
    return path;
  }

  async function list(input: string, options: Page & { filter?: string } = {}) {
    const path = locate(input, true);
    if (!(await inspect(path))?.isDirectory()) {
      throw new Error("请指定本轮授权的文件夹。");
    }
    const filter = options.filter?.trim().toLowerCase() ?? "";
    const entries: Entry[] = [];
    for (const item of await readdir(path, { withFileTypes: true })) {
      const name = item.name.toLowerCase();
      if (filter.startsWith("*.") ? !name.endsWith(filter.slice(1)) : !name.includes(filter)) continue;
      if (!visible(join(path, item.name)) || (!item.isFile() && !item.isDirectory())) continue;
      entries.push({ name: item.name, kind: item.isDirectory() ? "directory" : "file" });
    }
    signal.throwIfAborted();
    entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
    const { offset, end, nextOffset } = page(entries.length, options, 200);
    return { path, entries: entries.slice(offset, end), total: entries.length, nextOffset };
  }

  async function readBinary(input: string, maxBytes: number) {
    const path = locate(input);
    if (!/^\.(?:pdf|png|jpe?g|webp|gif|bmp)$/i.test(extname(path))) throw new Error("请选择 PDF 或图片。");
    return read(path, maxBytes);
  }

  async function readText(input: string, options: Page = {}) {
    const path = locate(input);
    if (!note.test(extname(path)) && !/^\.(?:csv|tsv|tex|bib|rst|jsonl?)$/i.test(extname(path)) &&
        !(inWorkspace(path) && workspaceText.test(extname(path)))) {
      throw new Error("请选择 UTF-8 文本、Markdown、CSV、TSV、TeX、BibTeX、RST 或 JSON 文件。");
    }
    const { bytes } = await read(path, 16 * 1024 * 1024);
    const content = decodeText(bytes);
    const { offset, end, nextOffset } = page(content.length, options, 32000);
    return { path, text: content.slice(offset, end), total: content.length, nextOffset };
  }

  async function writeText(input: string, content: string, confirmOverwrite?: (path: string) => Promise<boolean>) {
    const path = locate(input);
    if (!note.test(extname(path))) throw new Error("只能保存 .md、.markdown 或 .txt 笔记。");
    if (!content.trim() || content.includes("\0")) throw new Error("请提供非空的笔记正文。");
    const original = await inspect(path);
    if (original) {
      if (!original.isFile()) throw new Error("请选择文件名，不能替换文件夹。");
      await access(path, constants.W_OK).catch(() => { throw new Error("该文件只读，未覆盖。"); });
      if (!await confirmOverwrite?.(path)) throw new Error("未获本次覆盖确认，原文件未改动。");
      await checkVersion();
    }
    async function checkVersion() {
      const current = await inspect(path);
      if (current?.ino !== original?.ino || current?.dev !== original?.dev ||
          current?.ctimeNs !== original?.ctimeNs || current?.mtimeNs !== original?.mtimeNs) {
        throw new Error("保存期间文件已变更，未覆盖。请重新查看后再确认。");
      }
    }
    await publish(path, content, !!original, checkVersion);
    return { path, bytes: Buffer.byteLength(content), overwritten: !!original };
  }

  return { roots: roots as readonly Root[], issues: issues as readonly string[], resolvePath, inWorkspace, list, readText, readBinary, writeText };
}
