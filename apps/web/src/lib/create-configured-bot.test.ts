import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { api, persistBotUpdate, type Bot } from "@/state/store";
import { BotCreationDraft, EMPTY_BOT_DEFAULTS } from "./bot-creation-draft";
import { createConfiguredBot } from "./create-configured-bot";

afterEach(() => vi.unstubAllGlobals());

describe("configured bot creation", () => {
  function fixture(selection?: Bot["modelSelection"]) {
    const draft = new BotCreationDraft(EMPTY_BOT_DEFAULTS, vi.fn());
    draft.patch({ name: "Fixture", notifications: false });
    let bot = { ...draft.bot, id: "created", threadId: "initial" } as Bot;
    if (selection) bot.modelSelection = selection;
    const events: string[] = [];
    const bodies: unknown[] = [];
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      events.push(`${init?.method} ${path}`);
      const body = JSON.parse(String(init?.body ?? "{}"));
      bodies.push(body);
      if (init?.method === "PATCH") bot = { ...bot, ...body };
      return { bot };
    }) as unknown as typeof api;
    return { draft, events, bodies, request };
  }

  it("applies tool restrictions atomically before a new bot is published", async () => {
    const f = fixture();
    f.draft.patch({ toolScope: { allow: [], deny: ["mcp:mail:send"] } });
    await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).toMatchObject({ settings: { toolScope: { allow: [], deny: ["mcp:mail:send"] } } });
    expect(f.bodies[1]).not.toHaveProperty("toolScope");
  });

  it("keeps the server-completed workspace effort when applying draft settings", async () => {
    const selection = { instanceId: "claude", model: "sonnet", effort: "high" as const };
    const f = fixture(selection);
    f.draft.setModel({ instanceId: selection.instanceId, model: selection.model });
    const result = await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).toMatchObject({ modelSelection: { instanceId: "claude", model: "sonnet" }, requireAvailableModel: true });
    expect(f.bodies[1]).not.toHaveProperty("modelSelection");
    expect(result.bot.modelSelection).toEqual(selection);
  });

  it("asks for no AI when none is set up, so the server makes the bot without one", async () => {
    const f = fixture();
    f.draft.setModel({ instanceId: "", model: "" });
    await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).not.toHaveProperty("modelSelection");
    expect(f.bodies[0]).not.toHaveProperty("requireAvailableModel");
    expect(f.events).not.toContain("DELETE /api/bots/created");
  });

  it("commits the draft's settings without reapplying the template", async () => {
    const f = fixture();
    const result = await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).toMatchObject({ useDefaults: false, name: "Fixture" });
    expect(result.bot).toMatchObject({ notifications: false });
    expect(result.warnings).toEqual([]);
    expect(f.events).toEqual(["POST /api/bots", "PATCH /api/bots/created"]);
  });
});
