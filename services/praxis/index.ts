import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

type Paper = { title: string; url: string; abstract: string; year?: number };
type CrossrefWork = {
  DOI?: string;
  title?: string[];
  abstract?: string;
  published?: { "date-parts"?: number[][] };
};

// Crossref 的摘要可能是 JATS；只把文字交给宿主，不渲染外部标签。
function plainText(value = "") {
  return value.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

export async function searchPapers(query: string, signal: AbortSignal): Promise<Paper[]> {
  signal.throwIfAborted();
  if (!query.trim()) throw new Error("请提供公开文献检索词。");
  const url = new URL("https://api.crossref.org/works");
  url.search = new URLSearchParams({
    "query.title": query.trim(), rows: "5", select: "title,DOI,abstract,published",
  }).toString();
  const response = await fetch(url, {
    headers: { "User-Agent": "Parallax/0.4" },
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (!response.ok) throw new Error("Crossref 检索失败，HTTP " + response.status);
  const body = await response.json() as { status: string; message?: { items?: CrossrefWork[] } };
  signal.throwIfAborted();
  if (body.status !== "ok" || !Array.isArray(body.message?.items)) {
    throw new Error("无法识别 Crossref 返回的文献列表。");
  }
  const papers: Paper[] = [];
  for (const work of body.message.items) {
    const title = plainText(work.title?.[0]);
    if (!title || !work.DOI) continue;
    const doi = work.DOI.split("/").map(encodeURIComponent).join("/");
    const year = work.published?.["date-parts"]?.[0]?.[0];
    papers.push({ title, url: "https://doi.org/" + doi, abstract: plainText(work.abstract), year });
  }
  return papers;
}

// 仅运行这一组固定输入。到达时间均为 0，单机按预测长度升序、非抢占执行。
const requests = [
  { id: 1, tokens: 8, deadlineMs: 14, A: 12, B: 9 },
  { id: 2, tokens: 3, deadlineMs: 3, A: 1, B: 2 },
  { id: 3, tokens: 5, deadlineMs: 10, A: 8, B: 6 },
];

// 规划器须以宿主实际使用的三条请求为对照，而非方法模块的默认样例。
export const rankJobs = requests.map(({ id, tokens, deadlineMs, A, B }) =>
  ({ id: String(id), tokens, deadlineMs, before: A, after: B }));

function replay(predictor: "A" | "B") {
  const ordered = requests.toSorted((a, b) => a[predictor] - b[predictor]);
  let finishMs = 0;
  let absoluteError = 0;
  const trace = ordered.map(request => {
    finishMs += request.tokens;
    absoluteError += Math.abs(request.tokens - request[predictor]);
    return { id: request.id, finishMs, onTime: finishMs <= request.deadlineMs };
  });
  return {
    maeTokens: absoluteError / requests.length,
    delivered: trace.filter(step => step.onTime).length,
    trace,
  };
}

function experiment(runId: string) {
  const A = replay("A");
  const B = replay("B");
  const changed = A.trace.filter((step, i) => step.id !== B.trace[i].id).length;
  return {
    runId, completedAt: new Date().toISOString(), synthetic: true,
    method: "合成回放：请求均在 0 ms 到达，A、B 分别预测输出 token 数。单机按预测值升序执行，"
      + "不抢占，每个实际 token 耗时 1 ms，完成时刻不晚于截止时间即为按时交付。",
    requests, A, B, changed,
  };
}

type Receipt = { path: string; summary: string };

function receipt(data: ReturnType<typeof experiment>): Receipt {
  const { runId, A, B, changed } = data;
  return {
    path: join("实验", runId + ".json"),
    summary: `合成实验（A → B）：输出长度 MAE ${A.maeTokens} → ${B.maeTokens} token，`
      + `执行顺序改变 ${changed} 处，按时交付 ${A.delivered}/${A.trace.length} → ${B.delivered}/${B.trace.length}。`,
  };
}

async function readRecord(dataDir: string, runId: string): Promise<ReturnType<typeof experiment> | null> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(runId)) {
    throw new Error("实验标识必须是 UUID。");
  }
  const directory = join(dataDir, "实验");
  const file = join(directory, runId + ".json");
  try {
    if (!(await lstat(directory)).isDirectory() || !(await lstat(file)).isFile()) {
      throw new Error("实验目录和产物不能使用链接。");
    }
    const data = JSON.parse(await readFile(file, "utf8"));
    if (data?.runId !== runId || data.synthetic !== true || !data.completedAt
      || !Number.isInteger(data.changed) || !isDeepStrictEqual(data.requests, requests)
      || ![data.A, data.B].every(result =>
        Number.isFinite(result?.maeTokens) && Number.isInteger(result.delivered)
        && Array.isArray(result.trace) && result.trace.length === data.requests.length)) {
      throw new Error("实验产物与回执不符，未重新执行。");
    }
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function readExperiment(dataDir: string, runId: string): Promise<Receipt | null> {
  const record = await readRecord(dataDir, runId);
  return record && receipt(record);
}

// 只转换已落盘的轨迹，交由 mergeResearch 独立核对；恢复不再运行调度器。
export async function readExecution(dataDir: string, runId: string) {
  const data = await readRecord(dataDir, runId);
  if (!data) return null;
  function arm(which: "A" | "B", result: ReturnType<typeof replay>) {
    const trace = result.trace.map(({ id, finishMs, onTime }) => {
      const input = requests.find(job => job.id === id);
      if (!input || onTime !== (finishMs <= input.deadlineMs)) throw new Error("实验轨迹与请求不符。");
      return { id: String(id), prediction: input[which], deadlineMs: input.deadlineMs, completedMs: finishMs };
    });
    return { trace, mae: result.maeTokens, onTime: result.delivered };
  }
  return {
    ...receipt(data),
    observation: { synthetic: true as const, before: arm("A", data.A), after: arm("B", data.B) },
  };
}

export async function runExperiment(dataDir: string, runId: string, signal: AbortSignal): Promise<Receipt> {
  signal.throwIfAborted();
  const previous = await readExperiment(dataDir, runId);
  signal.throwIfAborted();
  if (previous) return previous;

  const directory = join(dataDir, "实验");
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) throw new Error("实验目录不能使用链接。");
  signal.throwIfAborted();
  const data = experiment(runId);
  const result = receipt(data);
  // 与 Workspace 的手稿一样，先落完整文件，再原子发布。产物本身就是恢复凭据。
  const temporary = join(directory, "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + "\n", {
      flag: "wx", flush: true, mode: 0o600, signal,
    });
    signal.throwIfAborted();
    await link(temporary, join(dataDir, result.path));
    return result;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      const existing = await readExperiment(dataDir, runId);
      if (existing) return existing;
    }
    throw error;
  } finally {
    await unlink(temporary).catch(() => {});
  }
}
