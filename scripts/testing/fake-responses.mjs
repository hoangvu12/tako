import { createServer } from "node:http";

export const messageItem = (text, n) => ({ id: `msg_${n}`, type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });

const listNoModels = (res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ models: [] }));
};

export async function startFakeResponses(reply, { isTurn = (req) => req.method === "POST", answerOther = listNoModels } = {}) {
  const captures = [];
  const server = createServer(async (req, res) => {
    if (!isTurn(req)) return answerOther(res);
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body;
    try { body = JSON.parse(raw); } catch { body = { raw }; }
    captures.push({ url: req.url, body, authorization: req.headers.authorization });
    const n = captures.length;
    const item = reply(body, n);
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of [
      { type: "response.created", response: { id: `resp_${n}`, status: "in_progress", output: [] } },
      { type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : item },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response: { id: `resp_${n}`, status: "completed", output: [item] } },
    ]) res.write(`data: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    captures,
    url: `http://127.0.0.1:${server.address().port}/v1`,
    async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); },
  };
}
