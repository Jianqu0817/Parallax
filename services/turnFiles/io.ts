import { randomUUID } from "node:crypto";
import { link, open, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { openScope } from "./scope.ts";

export const workspaceText = /^\.(?:txt|md|markdown|csv|tsv|tex|bib|rst|jsonl?|py|r|ipynb|ya?ml|toml)$/i;

export function decodeText(bytes: Uint8Array, preserveBom = false) {
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: preserveBom }).decode(bytes);
    if (content.includes("\0")) throw new Error();
  } catch {
    throw new Error("不是有效的 UTF-8 文本，请另存为 UTF-8。");
  }
  if (/-----BEGIN [\w ]*PRIVATE KEY-----|\bsk-[a-zA-Z0-9_-]{20,}|\b(?:api[_-]?key|access[_-]?token|password)["']?\s*[:=]\s*["']?[^\s"']{8,}/i.test(content)) {
    throw new Error("文本可能包含凭证，请先提供脱敏副本。");
  }
  return content;
}

export function fileIO(inspect: Awaited<ReturnType<typeof openScope>>["inspect"], signal: AbortSignal) {
  async function read(path: string, maxBytes: number) {
    const stat = await inspect(path);
    if (!stat?.isFile()) throw new Error("未找到该文件，请核对文件名。");
    if (stat.size > maxBytes) throw new Error("文件过大，请改用较小的文件或提供相关选段。");
    const file = await open(path, "r");
    try {
      const actual = await file.stat({ bigint: true });
      if (actual.ino !== stat.ino || actual.dev !== stat.dev || actual.size !== stat.size) {
        throw new Error("文件已变更，请重新读取。");
      }
      const bytes = await file.readFile({ signal });
      signal.throwIfAborted();
      return { path, bytes };
    } finally {
      await file.close();
    }
  }

  async function publish(path: string, content: string | Uint8Array, overwrite: boolean,
    checkVersion: () => Promise<void>, mode = 0o600) {
    signal.throwIfAborted();
    // Same-directory publish as in Workspace.saveNote: a concurrently created file wins.
    const temporary = join(dirname(path), `.${randomUUID()}.tmp`);
    const file = await open(temporary, "wx", mode);
    try {
      try {
        await file.writeFile(content, { signal });
        await file.sync();
      } finally {
        await file.close();
      }
      await checkVersion();
      signal.throwIfAborted();
      if (overwrite) await rename(temporary, path);
      else await link(temporary, path);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error as NodeJS.ErrnoException).code) throw error;
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("目标已存在，未覆盖。");
      throw new Error("笔记保存失败，请检查文件夹权限、可用空间及文件系统。");
    } finally {
      await unlink(temporary).catch(() => {});
    }
  }

  return { read, publish };
}
