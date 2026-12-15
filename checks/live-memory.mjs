// Manual, two independent Pi requests. Fixtures adapted from intelligence/tests/memory.test.mjs.
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareMemoryRuns, recallMemory } from "../intelligence/memory.ts";
import { modelInfo, openPi } from "../runtime/pi.ts";

const day = 86_400_000;
const scope = "synthetic-scheduling";
const query = "我之前为什么放弃了关于预测精度与按时交付数的猜想？最近有什么新依据？";
const questionId = "delivery";
const system = "只依据所附合成记录回答，区分原始猜想、反例、修订和新结果。缺少依据就指出。" +
  "用中文，最多四句话，每句用 [定位中的来源id] 标明依据。";

function memory(id, date, kind, text, links = {}) {
  const source = { id: "ref-" + id, scope, quote: text, via: kind === "idea" ? "user" : "receipt" };
  if (source.via === "user") Object.assign(source, { conversationId: "c-" + date, turnId: "t-" + id });
  return { id, scope, at: day * date, kind, text, sources: [source], questionId, ...links };
}

const timeline = [
  memory("idea", 1, "idea", "预测精度提高，按时交付数一定增加。"),
  memory("counter", 15, "observation", "只依赖排序的回放中，误差下降但名次没变，两次均按时交付 4 个。",
    { counters: "idea", conditions: "固定到达、服务时间和截止时间" }),
  memory("revision", 20, "idea", "预测精度提高要先改变调度决策，才有机会多交付。",
    { supersedes: "idea" }),
  memory("experiment", 120, "observation", "更换准入策略后按时交付 5 个，不能归因于预测器。",
    { supports: "revision" }),
];
// A lexical distractor in the same authorised scope tests unrelated injection.
const distractor = memory("weather", 118, "observation", "气象实验的降雨预测精度提高了 2 个百分点。",
  { questionId: "forecast" });
const request = { scope, query, questionId, history: true, now: 121 * day };

async function measure(dataDir, budget) {
  const { records, context, units } = recallMemory([...timeline, distractor], { ...request, budget });
  const prompt = query + "\n\n合成记忆：\n" + context;
  const session = await openPi(dataDir, null, system, []);
  const timeout = setTimeout(() => void session.abort(), 90_000);
  let firstReplyMs;
  try {
    const start = performance.now();
    session.subscribe(event => {
      if (event.type !== "message_update") return;
      const part = event.assistantMessageEvent;
      if (part.type === "text_delta" && part.delta.trim()) firstReplyMs ??= Math.round(performance.now() - start);
    });
    await session.prompt(prompt, { expandPromptTemplates: false });
    const last = session.messages.at(-1);
    const answer = session.getLastAssistantText();
    if (last?.role !== "assistant" || last.stopReason !== "stop" || !answer?.trim()) {
      throw new Error("模型未完成本次请求。");
    }
    const usage = last.usage;
    return {
      budget, units, context,
      sources: records.flatMap(row => row.sources.map(source => source.id)),
      injected: records.map(row => row.id),
      current: records.filter(row => row.status === "current").map(row => row.id),
      inputTokens: usage?.input > 0 || usage?.cacheRead > 0 || usage?.cacheWrite > 0 ? usage.input : undefined,
      cacheRead: usage?.cacheRead, cacheWrite: usage?.cacheWrite, firstReplyMs, answer,
    };
  } finally {
    clearTimeout(timeout);
    session.dispose();
  }
}

export async function measurePair(dataDir) {
  const model = modelInfo(dataDir).currentModelId;
  if (!model) throw new Error("缺少主模型配置。");
  const pair = {
    expectedSources: timeline.map(item => item.sources[0].id),
    relevant: timeline.map(item => item.id), obsolete: ["idea"],
    short: await measure(dataDir, 640),
    long: await measure(dataDir, 3000),
  };
  return { at: new Date().toISOString(), model, request, system, pair, summary: compareMemoryRuns([pair]) };
}

if (import.meta.main) {
  if (!process.env.PARALLAX_API_KEY) throw new Error("当前进程没有 PARALLAX_API_KEY，未发送请求。");
  const dir = await mkdtemp(join(tmpdir(), "parallax-live-memory-"));
  try {
    await copyFile(join(process.env.LOCALAPPDATA, "Parallax", "model.json"), join(dir, "model.json"));
    const report = await measurePair(dir);
    const output = join(import.meta.dirname, "../artifacts");
    await mkdir(output, { recursive: true });
    await writeFile(join(output, "live-memory.json"), JSON.stringify(report, null, 2));
  } catch {
    // Never print a provider exception: its message may contain request credentials.
    console.error("记忆对照未完成。请检查模型配置、接口与输出目录；未生成本轮完整报告。");
    process.exitCode = 1;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
