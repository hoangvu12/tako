import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";

import { removeTempDir } from "./cleanup.ts";
import { FakeLoginPage, LOGIN_FORM } from "./fake-login-page.ts";
import { freePortBlock } from "./ports.ts";

export async function fakeAgentBrowser(url: string, html = LOGIN_FORM) {
  const page = new FakeLoginPage(url, html);
  const freezes = { onClick: false };
  const tabs = [page];
  let front = page;
  const port = await freePortBlock([0], 19_960, 40);
  const engineArgs: string[][] = [];
  const proxies = new Set<string>();
  const bridge = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += String(chunk);
    const reply = (data: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
    try {
      if (req.url === "/api/command") {
        const command = JSON.parse(raw) as { action?: string; subaction?: string; text?: string; key?: string; selector?: string; script?: string };
        if (command.action === "evaluate") return reply({ success: true, data: await front.engine(["eval", command.script ?? ""]) });
        if (command.action === "keyboard" && command.subaction === "insertText" && typeof command.text === "string") await front.insertText(command.text);
        else if (command.action === "press" && typeof command.key === "string") await front.press(command.key);
        else if (command.action === "click" && typeof command.selector === "string") await front.click(command.selector);
        else return reply({ success: false });
        return reply({ success: true, data: {} });
      }
      if (req.url === "/mcp") {
        const call = JSON.parse(raw) as { name: string; arguments?: { script?: string; selector?: string } };
        if (call.name === "agent_browser_click") {
          const selector = call.arguments!.selector!;
          if (!front.window.document.querySelector(selector)) return reply({ isError: true, content: [{ type: "text", text: `Element not found: ${selector}` }] });
          await front.click(selector);
          return reply(freezes.onClick ? { isError: true, content: [{ type: "text", text: "The page did not answer in time." }] } : { content: [{ type: "text", text: "Clicked." }] });
        }
        if (call.name === "agent_browser_get_url") return reply({ content: [{ type: "text", text: front.window.location.href }] });
        if (call.name === "agent_browser_eval") return reply({ content: [{ type: "text", text: JSON.stringify(front.window.eval(call.arguments?.script ?? "")) }] });
        return reply({ isError: true, content: [{ type: "text", text: `unknown tool ${call.name}` }] });
      }
      const { args, proxy } = JSON.parse(raw) as { args: string[]; proxy?: string };
      engineArgs.push(args);
      const startsBrowser = args[0] !== "--version";
      if (startsBrowser) proxies.add(proxy ?? "none");
      const data = args[1] === "cdp-url" ? { cdpUrl: `ws://127.0.0.1:${port}/devtools/browser/fake` } : await front.engine(args);
      return reply({ success: true, data: data && "port" in data ? { ...data, port } : data });
    } catch (error) {
      return reply({ success: false, error: error instanceof Error ? error.message : String(error) });
    }
  });
  const devTools: Record<string, (params: Record<string, string>, sessionId: string) => unknown> = {
    "Target.getTargets": () => ({ targetInfos: tabs.map((tab, index) => ({ type: "page", targetId: String(index), url: tab.window.location.href })) }),
    "Target.attachToTarget": ({ targetId }) => ({ sessionId: targetId }),
    "Target.detachFromTarget": () => ({}),
    "Runtime.evaluate": ({ expression }, sessionId) => ({ result: { value: tabs[Number(sessionId)]!.window.eval(expression!) as unknown } }),
  };
  new WebSocketServer({ server: bridge }).on("connection", (socket) => socket.on("message", (data) => {
    const { id, method, params, sessionId } = JSON.parse(String(data));
    socket.send(JSON.stringify({ id, result: devTools[method]!(params, sessionId) }));
  }));
  await new Promise<void>((ready) => bridge.listen(port, "127.0.0.1", ready));

  const tools = mkdtempSync(join(tmpdir(), "tako-fake-agent-browser-"));
  const binaryPath = join(tools, "agent-browser");
  writeFileSync(binaryPath, `#!${process.execPath}
const args = process.argv.slice(2).filter((arg) => arg !== "--json" && arg !== "--no-webmcp");
const say = (value) => { process.stdout.write(JSON.stringify(value)); process.exit(0); };
const bridge = (path, body) => fetch("http://127.0.0.1:${port}" + path, { method: "POST", body: JSON.stringify(body) }).then((response) => response.text());
if (args[0] === "session" && args[1] === "list") say({ success: true, data: { sessions: [process.env.AGENT_BROWSER_SESSION] } });
else if (args[0] === "close" || args[0] === "set") process.exit(0);
else if (args[0] === "mcp") {
  const tool = (name, ...takes) => ({ name, description: name, inputSchema: { type: "object", properties: Object.fromEntries(takes.map((one) => [one, { type: "string" }])) } });
  const answer = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line);
    if (message.id === undefined) return;
    if (message.method === "initialize") answer(message.id, { protocolVersion: "2024-11-05", capabilities: { tools: {} } });
    else if (message.method === "tools/list") answer(message.id, { tools: [tool("agent_browser_get_url"), tool("agent_browser_eval", "script"), tool("agent_browser_click", "selector")] });
    else bridge("/mcp", message.params).then((text) => answer(message.id, JSON.parse(text)));
  });
}
else bridge("/engine", { args, proxy: process.env.AGENT_BROWSER_PROXY }).then((text) => { process.stdout.write(text); process.exit(0); }, () => process.exit(1));
`, { mode: 0o755 });

  const executablePath = join(tools, "chrome");
  return {
    page, freezes, engineArgs, proxies, binaryPath, executablePath,
    env: { TAKO_AGENT_BROWSER_PATH: binaryPath, AGENT_BROWSER_EXECUTABLE_PATH: executablePath },
    openTab: (at: string): FakeLoginPage => {
      front = new FakeLoginPage(at, LOGIN_FORM);
      tabs.push(front);
      return front;
    },
    close: async () => {
      for (const tab of tabs) tab.close();
      await new Promise((done) => bridge.close(done));
      await removeTempDir(tools);
    },
  };
}
