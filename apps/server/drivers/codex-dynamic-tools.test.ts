import { describe, expect, it } from "vite-plus/test";

import { codexDynamicToolReply, codexDynamicToolParams } from "./codex-dynamic-tools.ts";

describe("codex dynamic tools", () => {
  it("is loaded up front on a Codex that takes dynamic tools, and left out on an older or unknown one", () => {
    expect(codexDynamicToolParams("0.167.0").dynamicTools).toContainEqual(
      expect.objectContaining({ type: "function", name: "set_status", deferLoading: false, inputSchema: expect.objectContaining({ required: ["status"] }) }),
    );
    expect(codexDynamicToolParams("0.167.0").dynamicTools).toContainEqual(expect.objectContaining({ name: "send_message", deferLoading: false, inputSchema: expect.objectContaining({ required: ["end_turn"] }) }));
    expect(codexDynamicToolParams("0.170.2").dynamicTools).toContainEqual(expect.objectContaining({ name: "react", deferLoading: false, inputSchema: expect.objectContaining({ required: ["emoji"] }) }));
    expect(codexDynamicToolParams("0.166.9")).toEqual({});
    expect(codexDynamicToolParams(null)).toEqual({});
  });

  it("answers set_status, tells send_message and react what the chat did with them, and refuses any other dynamic tool", async () => {
    const posted: unknown[] = [];
    const home = (answer: Record<string, unknown>) => ({
      apiResponse: async (path: string, init?: { body?: unknown }) => { posted.push([path, JSON.parse(String(init?.body))]); return { ok: true, status: 200, body: answer }; },
    });
    expect(await codexDynamicToolReply({ tool: "set_status", namespace: null, arguments: { status: "x" } }, home({})))
      .toEqual({ result: { contentItems: [{ type: "inputText", text: "ok" }], success: true } });
    expect(await codexDynamicToolReply({ tool: "send_message", arguments: { text: "Done.", end_turn: true } }, home({ text: "Sent." })))
      .toEqual({ result: { contentItems: [{ type: "inputText", text: "Sent." }], success: true } });
    expect(posted).toEqual([["/api/internal/send-message", { text: "Done.", end_turn: true }]]);
    expect(await codexDynamicToolReply({ tool: "send_message", arguments: { text: "Done.", end_turn: false } }, home({ text: "Not sent: the person stopped this turn.", isError: true })))
      .toEqual({ result: { contentItems: [{ type: "inputText", text: "Not sent: the person stopped this turn." }], success: false } });
    expect(await codexDynamicToolReply({ tool: "react", arguments: { emoji: "❤️", end_turn: true } }, home({ text: "Reacted ❤️ to the person's message." })))
      .toEqual({ result: { contentItems: [{ type: "inputText", text: "Reacted ❤️ to the person's message." }], success: true } });
    expect(posted.at(-1)).toEqual(["/api/internal/react", { emoji: "❤️" }]);
    expect(await codexDynamicToolReply({ tool: "run_anything" }, home({}))).toMatchObject({ error: { code: -32601 } });
    expect(await codexDynamicToolReply({ tool: "set_status", namespace: "other" }, home({}))).toMatchObject({ error: { code: -32601 } });
  });

  it("refuses a send that does not say whether it ends the turn, and posts nothing", async () => {
    const posted: unknown[] = [];
    const home = { apiResponse: async (path: string) => { posted.push(path); return { ok: true, status: 200, body: { text: "Sent." } }; } };
    const reply = await codexDynamicToolReply({ tool: "send_message", arguments: { text: "Done." } }, home);
    expect(reply).toEqual({ result: { contentItems: [{ type: "inputText", text: "Not sent: end_turn is required, true on your last bubble this turn and false otherwise." }], success: false } });
    expect(posted).toEqual([]);
  });
});
