// Loopback-only Chat Completions fixture. No upstream and no model.
import { createServer } from "node:http";
import { once } from "node:events";

export async function startEndpoint(reply = ({ text, end }) => {
  text("你好，");
  text("我是小Z。");
  end();
}) {
  const requests = [];
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    for await (const piece of req) body += piece;
    const request = JSON.parse(body);
    requests.push(request);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    function chunk(delta, finish_reason = null) {
      const event = {
        id: "chatcmpl-" + requests.length, object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000), model: request.model,
        choices: [{ index: 0, delta, finish_reason }],
      };
      res.write("data: " + JSON.stringify(event) + "\n\n");
    }
    function end(reason = "stop") {
      chunk({}, reason);
      res.end("data: [DONE]\n\n");
    }
    chunk({ role: "assistant" });
    await reply({
      request, response: res, count: requests.length,
      text: content => chunk({ content }), end,
      tool(name, args) {
        chunk({ tool_calls: [{ index: 0, id: "call_" + requests.length, type: "function",
          function: { name, arguments: JSON.stringify(args) } }] });
        end("tool_calls");
      },
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
    requests,
    close() {
      server.closeAllConnections();
      return new Promise(resolve => server.close(resolve));
    },
  };
}
