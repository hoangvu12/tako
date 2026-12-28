// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  api: vi.fn(),
  config: { tts: { configured: true, provider: "elevenlabs", voice: "" } } as Record<string, unknown>,
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: { config: fixture.config }, dispatch: vi.fn() }),
}));

const { VoiceSettings } = await import("./VoiceSettings");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const says = () => host.querySelector("[role=alert]")?.textContent;

const pepper: Bot = {
  id: "pepper", threadId: "t", name: "Pepper", title: "", description: "", color: "orange",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "codex", model: "m" },
};

const overTheWire = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  try {
    return Response.json(await fixture.api(String(input), init) ?? {});
  } catch (refused) {
    return Response.json({ error: (refused as Error).message }, { status: 500 });
  }
};
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  forgetAnswers();
  vi.stubGlobal("fetch", overTheWire);
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); fixture.api.mockReset(); vi.unstubAllGlobals(); delete document.documentElement.dataset.reducedMotion; });

it("a voice list that could not be fetched says so, instead of an empty picker", async () => {
  fixture.api.mockRejectedValue(new Error("ElevenLabs didn't answer."));
  await act(async () => root.render(createElement(VoiceSettings, { bot: pepper, onPatch: vi.fn() })));
  await see(() => expect(says()).toBe("ElevenLabs didn't answer."));
});

const show = (provider: string) => {
  fixture.config = { tts: { configured: true, provider, voice: "" } };
  return act(async () => root.render(createElement(VoiceSettings, { bot: { ...pepper }, onPatch: vi.fn() })));
};

it("a service's reason for having no voices goes once the next service lists its own", async () => {
  fixture.api.mockResolvedValue({ voices: [], error: "ElevenLabs refused the key." });
  await show("elevenlabs");
  await see(() => expect(says()).toBe("ElevenLabs refused the key."));
  fixture.api.mockResolvedValue({ voices: [{ id: "v1", label: "Mira" }] });
  await show("cartesia");
  await see(() => expect(says()).toBeUndefined());
});

it("says why a voice couldn't be added, also when the list could not be fetched meanwhile", async () => {
  let refuse: (error: Error) => void = () => {};
  fixture.api.mockImplementation((path: string) => {
    if (path.endsWith("/add")) return new Promise((_, reject) => { refuse = reject; });
    return path.includes("q=") ? Promise.resolve({ voices: [{ id: "lib", label: "Library Rachel", publicOwnerId: "owner" }] }) : Promise.reject(new Error("ElevenLabs didn't answer."));
  });
  await show("elevenlabs");
  await act(async () => { host.querySelector<HTMLButtonElement>("button[aria-label=\"Pepper's voice\"]")!.click(); });
  const search = document.querySelector<HTMLInputElement>("[data-dropdown-list] input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "rachel");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const rachel = () => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((row) => row.textContent?.includes("Library Rachel") && row.getAttribute("aria-disabled") === null);
  await see(() => expect(rachel()).toBeDefined());
  await act(async () => { rachel()!.click(); });
  await see(() => expect(says()).toBe("ElevenLabs didn't answer."));
  await act(async () => refuse(new Error("Your plan has no room for another voice.")));
  await see(() => expect(says()).toContain("Your plan has no room for another voice."));
});
