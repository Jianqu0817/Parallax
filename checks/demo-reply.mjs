import { events, turn } from "../contracts/examples.ts";

export const claim = "只要服务时间缩短，总耗时就一定会缩短。";
const board = events.find(event => event.type === "board");

// Deliberately restricted to the two synthetic questions. Never answer a different paper with the example.
export function demoReply({ request, text, tool, end }) {
  const message = request.messages.findLast(item => item.role === "user");
  const input = JSON.stringify(message?.content ?? "");
  if (input.includes(claim)) {
    text("【本机演示】如果服务时间少了 1 秒，排队却多了 2 秒，总耗时反而会多 1 秒。");
    text("可以对同一组请求同时记录入队、开始服务和完成时刻。");
  } else if (input.includes(turn.text) && input.includes(turn.selection.quote)) {
    if (request.messages.at(-1).role !== "tool") {
      return tool("board", { blockId: board.blockId, markdown: board.markdown });
    }
    text("【本机演示】");
    for (const event of events) if (event.type === "delta") text(event.text);
  } else {
    text("【本机演示】这里没有连接推理模型。请打开合成论文第 3 页，选中“" +
      turn.selection.quote + "”并提问“" + turn.text + "”，或辨析“" + claim + "”。");
  }
  end();
}
