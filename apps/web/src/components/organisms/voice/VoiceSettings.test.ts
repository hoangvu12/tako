// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  api: vi.fn(),
  config: { tts: { configured: true, provider: "elevenlabs", voice: "" } } as Record<string, unknown>,
  platform: "darwin",
}));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { host: { platform: fixture.platform } } }),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: { config: fixture.config }, dispatch: vi.fn() }),
}));

const { VoiceSettings } = await import("./VoiceSettings");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIBRARY = { id: "lib-1", label: "Library Rachel", description: "irish", publicOwnerId: "owner2" };
const bot = (id: string): Bot => ({
  id, threadId: "t", name: id, title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "codex", model: "m" },
});

const overTheWire = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  try {
    return Response.json(await fixture.api(String(input), init) ?? {});
  } catch (refused) {
    return Response.json({ error: (refused as Error).message }, { status: 500 });
  }
};
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  forgetAnswers();
  vi.stubGlobal("fetch", overTheWire);
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  fixture.api.mockReset();
  vi.unstubAllGlobals();
});

function addLater() {
  let resolve!: (value: { voiceId: string }) => void;
  const added = new Promise<{ voiceId: string }>((done) => (resolve = done));
  fixture.api.mockImplementation((path: string) =>
    path === "/api/tts/voices/add" ? added : Promise.resolve({ voices: [LIBRARY] }));
  return resolve;
}

const render = (forBot: Bot, onPatch: (patch: Record<string, unknown>) => void) =>
  act(async () => root.render(createElement(VoiceSettings, { bot: forBot, onPatch })));
const trigger = () => host.querySelector<HTMLButtonElement>("[data-voice-picker]")!;

async function pickLibraryVoice() {
  await act(async () => trigger().click());
  const row = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent?.includes("Library Rachel"))!;
  await act(async () => row.click());
}

describe("VoiceSettings", () => {
  it("sets a library voice once ElevenLabs has added it, and says it is adding meanwhile", async () => {
    const resolve = addLater();
    const onPatch = vi.fn();
    await render(bot("pepper"), onPatch);
    await pickLibraryVoice();

    expect(fixture.api).toHaveBeenCalledWith("/api/tts/voices/add", expect.objectContaining({ method: "POST" }));
    expect(trigger().textContent).toContain("Adding…");
    await act(async () => resolve({ voiceId: "added-1" }));
    expect(onPatch).toHaveBeenCalledWith({ voice: "added-1" });
    expect(trigger().disabled).toBe(false);
  });

  it("drops an add that settles after the bot changed, so it never lands on the wrong bot", async () => {
    const resolve = addLater();
    const onPatch = vi.fn();
    await render(bot("pepper"), onPatch);
    await pickLibraryVoice();

    await render(bot("salt"), onPatch);
    expect(trigger().textContent).not.toContain("Adding…");
    await act(async () => resolve({ voiceId: "added-1" }));
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("a voice list that could not be fetched says so, instead of an empty picker", async () => {
    fixture.api.mockRejectedValue(new Error("ElevenLabs didn't answer."));
    await render(bot("pepper"), vi.fn());
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fixture.api).toHaveBeenCalledWith(expect.stringContaining("/api/tts/voices"), expect.anything());
    expect(host.querySelector("[role=alert]")?.textContent).toBeTruthy();
  });

  const provider = () => host.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Voice provider"]')!;
  const keyField = () => host.querySelector('input[type="password"]');
  const choices = () => [...document.querySelectorAll<HTMLElement>('[role="listbox"]:not([inert]) [role="option"]')];

  it("leads with the built-in voice, chosen and with no key field, for a bot with no saved choice", async () => {
    fixture.config = { tts: { configured: true, ready: true, voice: "" } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    expect(provider().textContent).toContain("Built-in Mac voices");
    expect(keyField()).toBeNull();
    expect(host.textContent).toContain("Works now, no key needed");
  });

  it.each([["openai", "OpenAI"], ["xai", "xAI"]])("sends a phone to the bots' computer for a missing %s key instead of a page it lacks", async (chosen, service) => {
    fixture.config = { tts: { configured: false, provider: chosen, voice: "" } };
    const openKeys = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Open API keys");
    await render(bot("pepper"), vi.fn());
    expect(openKeys()).toBeDefined();
    document.documentElement.dataset.mobileApp = "true";
    try {
      await render(bot("salt"), vi.fn());
      expect(openKeys()).toBeUndefined();
      expect(host.textContent).toContain(`Add your ${service} key on the computer your bots run on, in settings under models.`);
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("keeps a saved provider chosen and shows its key field only then", async () => {
    fixture.config = { tts: { configured: false, provider: "elevenlabs", voice: "" } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    expect(provider().textContent).toContain("ElevenLabs");
    expect(keyField()).not.toBeNull();
  });

  it("shows the voice that speaks in place of a saved one the service no longer has", async () => {
    fixture.config = { tts: { configured: true, provider: "openai", voice: "" } };
    fixture.api.mockResolvedValue({ voices: [{ id: "marin", label: "Marin" }, { id: "coral", label: "Coral", standsInFor: ["nova"] }] });
    await render({ ...bot("pepper"), voice: "nova" }, vi.fn());
    expect(trigger().textContent).toContain("Coral");
    await render({ ...bot("salt"), voice: "marin" }, vi.fn());
    expect(trigger().textContent).toContain("Marin");
  });

  it("lists the built-in voice and the other eight providers under one select", async () => {
    fixture.config = { tts: { configured: true, provider: "system", voice: "" } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    await act(async () => provider().click());
    expect(choices().map((option) => option.textContent)).toEqual([
      "Built-in Mac voices", "ElevenLabs", "Fish Audio", "Grok (xAI)", "Gemini", "OpenAI", "Deepgram", "Cartesia", "Chatterbox (local)",
    ]);
  });

  it("offers no built-in voice where the host has none, and falls back to ElevenLabs", async () => {
    fixture.platform = "linux";
    fixture.config = { tts: { configured: false, voice: "" } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    fixture.platform = "darwin";
    expect(provider().textContent).toContain("ElevenLabs");
    await act(async () => provider().click());
    expect(choices().map((option) => option.textContent)).not.toContain("Built-in Mac voices");
  });

  it("saves the provider picked in the select", async () => {
    fixture.config = { tts: { configured: true, provider: "system", voice: "" } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    await act(async () => provider().click());
    await act(async () => choices().find((option) => option.textContent === "Fish Audio")!.click());
    expect(fixture.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ tts: { provider: "fish" } }) });
  });
});
