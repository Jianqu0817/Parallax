import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { MemoryItem } from "../../contracts/v05.ts";

export interface Ledger {
  items: MemoryItem[];
  withdrawn: string[];
  revoked: string[];
  retired: string[];
}

const transfer = "Parallax-memory.json";
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function decode(raw: string): Ledger {
  const data: Ledger = JSON.parse(raw);
  if (!Array.isArray(data.items) || !data.items.every(item => uuid.test(item.id) &&
      typeof item.text === "string" && typeof item.sourceId === "string" && typeof item.quote === "string" &&
      typeof item.conversationId === "string" && Number.isFinite(item.at)) ||
      ![data.withdrawn, data.revoked, data.retired].every(ids =>
        Array.isArray(ids) && ids.every(id => typeof id === "string"))) {
    throw new Error("记忆记录不完整，请核对文件。");
  }
  return data;
}

async function read(path: string): Promise<string | undefined> {
  try {
    if (!(await lstat(path)).isFile()) throw new Error("记忆文件不能使用链接。");
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function replace(directory: string, name: string, content: string) {
  const temp = join(directory, "." + randomUUID() + ".tmp");
  try {
    await writeFile(temp, content, { flag: "wx", flush: true, mode: 0o600 });
    await rename(temp, join(directory, name));
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export async function readExport(directory: string) {
  const raw = await read(join(directory, transfer));
  if (!raw) throw new Error("请选择包含 Parallax-memory.json 的目录。");
  return decode(raw);
}

export async function writeExport(directory: string, ledger: Ledger, markdown: string) {
  const preview=join(directory,"记忆与修订.md");
  const options={ flag: "wx", flush: true, mode: 0o600 };
  await writeFile(preview,markdown,options);
  try {
    await writeFile(join(directory, transfer), json(ledger), options);
  } catch(error) {
    await unlink(preview);
    throw error;
  }
}

export function openArchive(dataDir: string, db: DatabaseSync) {
  // 重新放回旧目录时，额外合并本机已经执行的撤回决定。此表不含正文，不随索引清空。
  db.exec("CREATE TABLE IF NOT EXISTS memory_exclusions(conversation TEXT PRIMARY KEY, exclusions TEXT NOT NULL)");
  const index = new Map<string, { ledger: Ledger; raw?: string }>();
  async function directory(owner: string, create: boolean) {
    if (!uuid.test(owner)) throw new Error("会话标识无效。");
    let path = dataDir;
    for (const part of ["视差手稿", "记忆", owner]) {
      path = join(path, part);
      if (create) await mkdir(path, { recursive: true });
      try {
        if (!(await lstat(path)).isDirectory()) throw new Error("记忆目录不能使用链接。");
      } catch (error) {
        if (!create && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
    }
    return path;
  }

  async function load(owner: string): Promise<Ledger> {
    const existing = index.get(owner);
    if (existing) return existing.ledger;
    const path = await directory(owner, false);
    const raw = path && await read(join(path, "记录.json"));
    const ledger: Ledger = raw !== undefined ? decode(raw) : { items: [], withdrawn: [], revoked: [], retired: [] };
    const row = db.prepare("SELECT exclusions FROM memory_exclusions WHERE conversation=?").get(owner);
    if (row) {
      const prior: Omit<Ledger,"items"> = JSON.parse(String(row.exclusions));
      for (const key of ["withdrawn", "revoked", "retired"] as const) {
        ledger[key] = [...new Set([...ledger[key], ...prior[key]])];
      }
    }
    ledger.items = ledger.items.filter(item => item.conversationId === owner && !ledger.withdrawn.includes(item.id));
    index.set(owner, { ledger, raw });
    return ledger;
  }

  function labels(item:MemoryItem) {
    const space=db.prepare(`SELECT s.name,c.scope FROM conversations c LEFT JOIN spaces s
      ON s.kind=c.scope->>'kind' AND s.id=c.scope->>'id' WHERE c.id=?`).get(item.conversationId);
    const question=item.questionId && db.prepare(`SELECT q.original FROM questions q JOIN question_links l
      ON l.question=q.id WHERE l.conversation=? AND q.id=?`).get(item.conversationId,item.questionId);
    return {project:String(space?.name??"自由对话"),question:question?String(question.original):undefined,
      revisionReason:item.revisionReason};
  }

  async function directoryGuide(owner:string,ledger:Ledger){
    const path=await directory(owner,false);
    if(!path) return;
    const marker="<!-- Parallax 自动生成的记忆目录 -->";
    const name="目录-"+owner+".md";
    const previous=await read(join(path,"..",name));
    if(previous!==undefined && !previous.startsWith(marker)) return;
    const lines=[marker,"","正文可编辑；更改需在记忆中心确认。",""];
    for(const item of ledger.items){
      if(ledger.revoked.includes(item.sourceId)) continue;
      const {project,question}=labels(item);
      const label=[project,question,item.author,new Date(item.at).toLocaleDateString("zh-CN")]
        .filter(Boolean).join(" · ").replace(/[\[\]\r\n]/g," ");
      lines.push(`- [${label}](${owner}/${item.id}.md)`);
    }
    await replace(join(path,".."),name,lines.join("\n"));
  }

  async function commit(owner: string, next: Ledger) {
    const path = (await directory(owner, true))!;
    const previous = await load(owner);
    if (await read(join(path, "记录.json")) !== index.get(owner)?.raw) {
      throw new Error("记忆清单已被外部修改，未覆盖。请检查清单后重建索引。");
    }
    const priorIds = new Set(previous.items.map(item => item.id));
    // 新正文先落盘，最后发布清单。绝不以旧缓存覆盖工作副本。
    for (const item of next.items) {
      if (priorIds.has(item.id)) continue;
      const file = join(path, item.id + ".md");
      if (await read(file) === undefined) {
        await writeFile(file, item.text, { flag: "wx", flush: true, mode: 0o600 });
      }
    }
    const raw = json(next);
    await replace(path, "记录.json", raw);
    const { withdrawn, revoked, retired } = next;
    db.prepare("INSERT OR REPLACE INTO memory_exclusions VALUES(?,?)")
      .run(owner, JSON.stringify({ withdrawn, revoked, retired }));
    index.set(owner, { ledger: next, raw });
    await directoryGuide(owner,next);
  }

  async function draft(item: MemoryItem) {
    const path = await directory(item.conversationId, false);
    return path ? read(join(path, item.id + ".md")) : undefined;
  }

  async function finishDraft(item: MemoryItem, expected: string, remove: boolean) {
    const path = (await directory(item.conversationId, true))!;
    const file = join(path, item.id + ".md");
    if (await read(file) !== expected) throw new Error("正文又有变更，请刷新后核对。");
    if (remove) await unlink(file);
    else await replace(path, item.id + ".md", item.text);
  }

  return { load, commit, draft, finishDraft, labels, directoryGuide, rebuild: () => index.clear() };
}
