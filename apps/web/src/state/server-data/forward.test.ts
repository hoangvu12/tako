import { afterEach, expect, it, vi } from "vite-plus/test";
import { forwarderOf } from "./forward";

afterEach(() => { vi.unstubAllGlobals(); });

it("sends the very same message again when the answer to the first press is lost", async () => {
  const received: string[] = [];
  let copies = 0;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path.endsWith("/forward")) {
      return Response.json({ forwarded: { from: { botId: "nova", name: "Nova", color: "orange" }, by: "bot" }, attachments: [`<attached-file path="/files/copy-${++copies}.md" name="Garden plan.md" />`] });
    }
    received.push(String(init.body));
    if (received.length === 1) throw new TypeError("Failed to fetch");
    return Response.json({ ok: true }, { status: 202 });
  });
  const forwardTo = forwarderOf({ threadId: "from", messageId: "plan" });
  const press = () => forwardTo({ botId: "juniper", threadId: "to" }, "Can you draw this?", "send-0123456789abcdef");
  await expect(press()).rejects.toThrow();
  await press();
  expect(received).toHaveLength(2);
  expect(received[1]).toBe(received[0]);
});
