import { randomUUID } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { access, link, mkdir, realpath, rmdir, unlink } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FileRevision } from "../../contracts/agent.ts";
import { decodeText, fileIO, workspaceText } from "../turnFiles/io.ts";
import { openScope } from "../turnFiles/scope.ts";

type Confirm = (path: string, preview: string) => Promise<boolean>;
type Change = {
  label: string;
  path: string;
  destination?: string;
  before?: Uint8Array;
  after?: Uint8Array;
  mode?: number;
};
const maxText = 16 * 1024 * 1024;
const conflict = "文件已变更，未改动。请重新查看当前版本。";

// Snapshots stay in protected application data, never in the folder exposed to tools.
// A durable pending row precedes any destructive step; even an interrupted delete
// can be restored. History only projects metadata, never the original contents.
export function openJournal(dataDir: string, root: string, signal = new AbortController().signal,
  ensureWritable: () => void = () => {}) {
  function database<T>(run: (db: DatabaseSync) => T) {
    const db = new DatabaseSync(join(dataDir, "file-journal.sqlite"));
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS changes (
          id TEXT PRIMARY KEY, workspace TEXT NOT NULL, at INTEGER NOT NULL, label TEXT NOT NULL,
          path TEXT NOT NULL, destination TEXT, before BLOB, after BLOB, mode INTEGER,
          state TEXT NOT NULL DEFAULT 'pending'
        );
        CREATE INDEX IF NOT EXISTS workspace_changes ON changes(workspace, at DESC)
      `);
      return run(db);
    } finally {
      db.close();
    }
  }

  function checkWrite() {
    signal.throwIfAborted();
    ensureWritable();
  }

  async function session() {
    const { locate, inspect } = await openScope("", signal, [dataDir], root);
    const workspace = await realpath(root);
    const { read, publish } = fileIO(inspect, signal);
    function target(input: string) {
      const path = locate(input);
      if (!relative(root, path)) throw new Error("不能改动受托工作区根目录。");
      return path;
    }
    async function unchanged(path: string, prior?: BigIntStats) {
      const current = await inspect(path);
      if (current?.dev !== prior?.dev || current?.ino !== prior?.ino ||
          current?.mtimeNs !== prior?.mtimeNs || current?.ctimeNs !== prior?.ctimeNs) throw new Error(conflict);
      checkWrite();
    }
    async function save(change: Change, action: () => Promise<void>) {
      checkWrite();
      const id = randomUUID();
      const { label, path, destination, before, after, mode } = change;
      // A Windows short path and its long form can name the same granted directory.
      database(db => db.prepare(`INSERT INTO changes(id,workspace,at,label,path,destination,before,after,mode)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(id, workspace, Date.now(), label, relative(root, path), destination ? relative(root, destination) : null,
        before ?? null, after ?? null, mode ?? null));
      try {
        await action();
      } catch (error) {
        database(db => db.prepare("DELETE FROM changes WHERE id=?").run(id));
        throw error;
      }
      database(db => db.prepare("UPDATE changes SET state='done' WHERE id=?").run(id));
      return { id, path, label };
    }
    return { target, inspect, workspace, read, publish, unchanged, save };
  }

  async function history(): Promise<FileRevision[]> {
    const { workspace } = await session();
    return database(db => db.prepare(`SELECT id,at,label,path,state FROM changes
      WHERE workspace=? ORDER BY at DESC,rowid DESC`).all(workspace).map(row => ({
      id: String(row.id), at: Number(row.at), path: join(root, String(row.path)),
      label: String(row.label) + (row.state === "pending" ? "（上次执行中断，请核实）" : ""),
      undone: row.state === "undone",
    })));
  }

  async function writeText(input: string, value: string | { oldText: string; newText: string }, approve?: Confirm) {
    checkWrite();
    const { target, inspect, read, publish, unchanged, save } = await session();
    const path = target(input);
    if (!workspaceText.test(extname(path))) throw new Error("请选择笔记、Python、TeX、CSV 等工作区文本文件。");
    const prior = await inspect(path);
    if (prior && !prior.isFile()) throw new Error("不能用文件替换文件夹。");
    const before = prior && (await read(path, maxText)).bytes;
    const original = before && decodeText(before, true);
    let text: string;
    if (typeof value === "string") {
      text = value;
    } else {
      if (original === undefined) throw new Error("编辑前请指定已有文件。");
      const { oldText, newText } = value;
      const start = original.indexOf(oldText);
      if (!oldText || start < 0 || start !== original.lastIndexOf(oldText)) throw new Error("原文必须精确匹配一处，请读取文件并提供足够上下文。");
      text = original.slice(0, start) + newText + original.slice(start + oldText.length);
    }
    if (!text.trim()) throw new Error("请提供非空正文。");
    const after = Buffer.from(text);
    if (after.length > maxText) throw new Error("请将文本控制在 16 MiB 以内。");
    decodeText(after);
    if (prior) {
      await access(path, constants.W_OK).catch(() => { throw new Error("该文件只读，未覆盖。"); });
      if (!await approve?.(path, text)) throw new Error("未获本次覆盖确认，原文件未改动。");
      await unchanged(path, prior);
    }
    const mode = prior ? Number(prior.mode & 0o777n) : 0o600;
    const label = !prior ? "新建文件" : typeof value === "string" ? "覆盖文件" : "编辑文件";
    const revision = await save({ label, path, before, after, mode },
      () => publish(path, after, !!prior, () => unchanged(path, prior), mode));
    return { ...revision, bytes: after.length, overwritten: !!prior };
  }

  async function makeDirectory(input: string) {
    checkWrite();
    const { target, inspect, save } = await session();
    const path = target(input);
    if (await inspect(path)) throw new Error("目标已存在。");
    return save({ label: "新建文件夹", path }, () => mkdir(path));
  }

  // link is exclusive: a destination created while waiting for approval wins.
  async function relocate(from: string, to: string) {
    await link(from, to);
    try {
      await unlink(from);
    } catch (error) {
      await unlink(to);
      throw error;
    }
  }

  async function moveOrDelete(input: string, action: { type: "move"; destination: string } | { type: "delete" }, approve: Confirm) {
    checkWrite();
    const { target, inspect, read, unchanged, save } = await session();
    const path = target(input);
    const prior = await inspect(path);
    if (!prior?.isFile()) throw new Error("只可移动或回收单个已有文件。");
    const destination = action.type === "delete" ? undefined : target(action.destination);
    if (destination) {
      if (await inspect(destination)) throw new Error("目标已存在，未覆盖。");
      if (extname(path).toLowerCase() !== extname(destination).toLowerCase()) throw new Error("移动时请保留原扩展名。");
    }
    const { bytes } = await read(path, 128 * 1024 * 1024);
    if (workspaceText.test(extname(path))) decodeText(bytes);
    const label = destination ? "移动至 " + relative(root, destination) : "回收文件";
    if (!await approve(path, destination ?? "")) throw new Error("未获确认，原文件未改动。");
    if (destination) await unchanged(destination);
    await unchanged(path, prior);
    const mode = Number(prior.mode & 0o777n);
    return save({ label, path, destination, before: bytes, mode },
      () => destination ? relocate(path, destination) : unlink(path));
  }

  async function undo(id: string): Promise<void> {
    checkWrite();
    const { workspace, target, inspect, read, publish, unchanged } = await session();
    const row = database(db => db.prepare(`SELECT path,destination,before,after,mode FROM changes
      WHERE workspace=? AND id=? AND state!='undone'`).get(workspace, id));
    if (!row) throw new Error("本工作区没有这项可撤销的变更。");
    const path = target(String(row.path));
    const prior = await inspect(path);
    const { before, after, destination, mode } = row;
    if (destination) {
      if (prior) throw new Error("原位置已有文件，未覆盖。");
      const current = target(String(destination));
      const moved = await inspect(current);
      const { bytes } = await read(current, 128 * 1024 * 1024);
      if (!(before instanceof Uint8Array) || !bytes.equals(before)) throw new Error(conflict);
      await unchanged(path);
      await unchanged(current, moved);
      await relocate(current, path);
    } else if (after instanceof Uint8Array) {
      if (!prior?.isFile() || !(await read(path, maxText)).bytes.equals(after)) throw new Error(conflict);
      await unchanged(path, prior);
      if (before instanceof Uint8Array) await publish(path, before, true, () => unchanged(path, prior), Number(mode));
      else await unlink(path);
    } else if (before instanceof Uint8Array) {
      if (prior) throw new Error("原位置已有文件，未覆盖。");
      checkWrite();
      await publish(path, before, false, () => unchanged(path), Number(mode));
    } else {
      if (!prior?.isDirectory()) throw new Error(conflict);
      checkWrite();
      await rmdir(path).catch(() => { throw new Error("仅能撤销空文件夹，请先处理其中的文件。"); });
    }
    database(db => db.prepare("UPDATE changes SET state='undone' WHERE id=?").run(id));
  }

  return { history, writeText, makeDirectory, moveOrDelete, undo };
}
