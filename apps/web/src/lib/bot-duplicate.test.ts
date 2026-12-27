import { api } from "@/state/api";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { Bot } from "@/state/store";
import { duplicateBot, duplicateBotProfile, duplicateCreateRequest, restrictedCopyRequest } from "./bot-duplicate";

describe("what a duplicated bot is created with", () => {
  it("asks for nothing when the source is not restricted", () => {
    expect(restrictedCopyRequest({})).toEqual({});
    expect(restrictedCopyRequest({ helperModel: true })).toEqual({});
  });

  it("carries the tool selection whenever the source has one, an empty one included", () => {
    const scope = { allow: ["native:read"], deny: ["native:bash"] };
    expect(restrictedCopyRequest({ toolScope: scope })).toEqual({ settings: { toolScope: scope } });
    expect(restrictedCopyRequest({ toolScope: { allow: [] } })).toEqual({ settings: { toolScope: { allow: [] } } });
  });

  it("keeps a copy off the helper model when its source is kept off it", () => {
    expect(restrictedCopyRequest({ helperModel: false })).toEqual({ settings: { helperModel: false } });
    // a value only a hand-edited bots.json could hold reads as never, as it does on the server
    for (const odd of ["false", 0, null]) {
      expect(restrictedCopyRequest({ helperModel: odd as unknown as boolean }), JSON.stringify(odd)).toEqual({ settings: { helperModel: false } });
    }
  });

  it("keeps a copy of a Read-only bot Read-only", () => {
    expect(restrictedCopyRequest({ approvals: "read-only" })).toEqual({ settings: { approvals: "read-only" } });
  });

  it("carries every restriction together, in the one request that creates the copy", () => {
    const source = { toolScope: { allow: [] }, helperModel: false, approvals: "read-only" as const };
    expect(restrictedCopyRequest(source)).toEqual({ settings: { toolScope: { allow: [] }, helperModel: false, approvals: "read-only" } });
  });

  it("keeps a copy of a VPS bot on its source's own server, and on the default when the source has none", () => {
    const source = {
      id: "src", threadId: "t", name: "Rio", title: "", description: "", notifications: true, color: "green", unread: false,
      modelSelection: { instanceId: "codex", model: "default" }, messages: [],
      cloudBackend: "vps", autoStartVps: true, vpsAlias: "alpha-vps",
    } as Bot;
    expect(duplicateBotProfile(source)).toMatchObject({ name: "Rio copy", cloudBackend: "vps", autoStartVps: true, vpsAlias: "alpha-vps" });
    const { vpsAlias: _alias, ...onDefault } = source;
    expect(duplicateBotProfile(onDefault as Bot).vpsAlias).toBeUndefined();
  });

  it("creates the copy with its name and look, so its first greeting names it and its face matches", () => {
    const source = { id: "src", threadId: "t", name: "Rio", color: "green", mascotBody: "heart", messages: [] } as unknown as Bot;
    expect(duplicateCreateRequest(source)).toEqual({ name: "Rio copy", color: "green", mascotBody: "heart", look: "plain", takoBody: "regular" });
    expect(duplicateCreateRequest({ ...source, look: "cape", takoBody: "tall" } as Bot)).toMatchObject({ look: "cape", takoBody: "tall" });
    expect(duplicateCreateRequest({ ...source, look: "crown" } as Bot)).toMatchObject({ look: "plain" });
    expect(duplicateBotProfile({ ...source, fallback: [{ instanceId: "claude", model: "claude-sonnet-5" }], voice: "ash" } as Bot))
      .toMatchObject({ color: "green", mascotBody: "heart", voice: "ash", fallback: [{ instanceId: "claude", model: "claude-sonnet-5" }] });
  });
});

describe("duplicating a bot that may not use every computer", () => {
  it.each([["no computer", "off"], ["a computer that was removed since", "28f9cef4bc4f"]])("keeps a copy to %s, though a later change to that is refused", async (_what, computer) => {
    const rio = { id: "rio", threadId: "t", name: "Rio", messages: [], computer } as unknown as Bot;
    let copy: Record<string, unknown> = {};
    const server = async (_path: string, init: RequestInit) => {
      const { settings, ...body } = JSON.parse(String(init.body));
      if (init.method === "PATCH" && "computer" in body) throw new Error("That computer isn't connected any more. Choose another one.");
      copy = { ...copy, ...body, ...settings };
      return { bot: { id: "copy", messages: [], ...copy } };
    };
    expect(await duplicateBot(rio, server as typeof api)).toMatchObject({ id: "copy", name: "Rio copy", computer });
  });
});

describe("duplicating a bot that lives on another device", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("makes the copy on that device, with the settings only that device has", async () => {
    const rio = { id: "rio", threadId: "t", name: "Rio", title: "", color: "green", messages: [], modelSelection: { instanceId: "codex", model: "m" } };
    const made: Record<string, Record<string, unknown>> = {};
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      const path = String(input), method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : {};
      if (path === "/api/bots/rio?onDevice=laptop-c") return new Response(JSON.stringify({ bot: { ...rio, soul: "Keeps the ledger" } }));
      const onDevice = new URL(path, "http://app.test").searchParams.get("onDevice") ?? "here";
      if (method === "POST") made[onDevice] = { id: "copy", threadId: "c", messages: [], ...body };
      else Object.assign(made[onDevice]!, body);
      return new Response(JSON.stringify({ bot: made[onDevice] }));
    }));
    const listed = { ...rio, fromIndex: true, device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: false } as unknown as Bot;

    expect(await duplicateBot(listed, api)).toMatchObject({ id: "copy", name: "Rio copy", device: { id: "laptop-c", name: "laptop-c" } });
    expect(Object.keys(made)).toEqual(["laptop-c"]);
    expect(made["laptop-c"]).toMatchObject({ name: "Rio copy", soul: "Keeps the ledger" });
  });
});
