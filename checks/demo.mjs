// An explicit, local demonstration: real Pi + host + files, scripted provider.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pageText, turn } from "../contracts/examples.ts";
import { claim, demoReply } from "./demo-reply.mjs";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;
const dataDir = await mkdtemp(join(tmpdir(), "parallax-demo-"));
const paper = join(dataDir, "合成论文.txt");
const endpoint = await startEndpoint(demoReply);
const options = { dataDir, pickFile: async () => paper };

async function show(host, question) {
  console.log("\n我：" + question.text);
  for await (const event of host.run(question)) {
    if (event.type === "source") console.log(`来源 · 第 ${event.anchor.page} 页：${event.anchor.quote}`);
    if (event.type === "board") console.log("板书：" + event.markdown);
    if (event.type === "delta") process.stdout.write(event.text);
    if (event.type === "end" && event.status !== "completed") throw Error(event.reason);
  }
  console.log();
}

let host;
async function runConsole() {
  host = await createHost(options);
  const { conversationId } = await host.open(turn.scope);
  const { resourceId, revision } = await host.pickSource(conversationId);
  const selection = { ...turn.selection, resourceId, revision };
  const question = { ...turn, conversationId, selection };
  console.log("\n静读：" + await host.readPage(resourceId, revision, 3));
  console.log("静读期间模型请求：" + endpoint.requests.length);
  await show(host, question);
  await host.close();
  host = await createHost(options);
  const { history } = await host.open(turn.scope, conversationId);
  console.log(`\n重新打开：已恢复 ${history.length} 轮。`);
  await show(host, { ...question, turnId: "t-02", action: "compare", activity: "debate",
    text: claim });
  const anchor = history[0].events.find(e => e.type === "source").anchor;
  console.log("\n返回第 3 页：" + await host.readPage(anchor.resourceId, anchor.revision, anchor.page));
}

try {
  console.log("视差 · 本机演示｜Pi SDK 实际运行，模型回答和工具请求来自合成脚本。");
  await writeFile(paper, "封面\f说明\f" + pageText);
  await writeFile(join(dataDir, "model.json"), JSON.stringify({ baseUrl: endpoint.baseUrl, model: "parallax-test" }));
  if (process.argv.includes("--desktop")) {
    console.log("临时演示数据会随退出清除。点击「打开学习资料」，粘贴以下完整文件路径：\n" + paper);
    console.log("第 3 页点选第二句，提问：" + turn.text + "\n再点辨析：" + claim);
    await promisify(execFile)(join(import.meta.dirname, "../dist/Parallax/Parallax.exe"), [], {
      env: { ...process.env, PARALLAX_DATA_DIR: dataDir },
    });
  } else {
    await runConsole();
  }
} finally {
  await host?.close();
  await endpoint.close();
  await rm(dataDir, { recursive: true, force: true });
}
