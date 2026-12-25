import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { ApiError, StoreProvider, type Bot } from "@/state/store";

vi.mock("./DesktopCapabilities", () => ({
  // capabilities still loading: a take-turns call cannot start yet
  useDesktopCapabilities: () => ({ capabilities: null, ready: false }),
}));

import { CallButton, CallOverlay } from "./CallView";
import { setCallMode } from "@/lib/call-mode";
import { endCall, startCall } from "@/lib/call";
import { configureLiveMedia, dismissStartPrompt, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";

const bot: Bot = {
  id: "atlas",
  threadId: "thread-atlas",
  name: "Atlas",
  title: "",
  description: "",
  notifications: true,
  color: "green",
  unread: false,
  modelSelection: { instanceId: "claude", model: "test" },
  messages: [],
};

const render = (element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(StoreProvider, null, element));

afterEach(() => {
  setCallMode("turns");
  resetLiveMedia();
  endCall();
  vi.unstubAllGlobals();
});

describe("call modes", () => {
  it("offers a Live call to one bot without on-device dictation or a configured voice", () => {
    setCallMode("turns");
    expect(render(createElement(CallButton, { bot }))).toContain('aria-label="Checking call availability"');

    setCallMode("live");
    const live = render(createElement(CallButton, { bot }));
    expect(live).toContain('aria-label="Live call with Atlas"');
    expect(live).not.toContain("bg-warning");
  });

  it("hangs up from the call button while this window is on a Live call", () => {
    vi.stubGlobal("window", { takoDesktop: { speechStop: vi.fn(async () => {}) } });
    setCallMode("live");
    configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
    void startLiveCall({ botId: bot.id, threadId: bot.threadId });
    const markup = render(createElement(CallButton, { bot }));
    expect(markup).toContain('aria-label="Hang up on Atlas"');
  });

  it("blocks other chats' call buttons while this window is on a Live call", () => {
    vi.stubGlobal("window", { takoDesktop: { speechStop: vi.fn(async () => {}) } });
    configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
    void startLiveCall({ botId: bot.id, threadId: bot.threadId });
    for (const mode of ["live", "turns"] as const) {
      setCallMode(mode);
      const other = render(createElement(CallButton, { bot: { ...bot, id: "juniper", name: "Juniper" } }));
      expect(other).toMatch(/<button[^>]*disabled=""[^>]*aria-label="On a live call"/);
    }
  });

  it("says Live calls use the person's own OpenAI key, with a way to API keys, under the call button when the harness has none", async () => {
    vi.stubGlobal("window", { takoDesktop: { speechStop: vi.fn(async () => {}) } });
    const track = { enabled: true, stop: vi.fn() };
    configureLiveMedia({
      getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) as unknown as MediaStream,
      createPeer: () => ({
        iceGatheringState: "complete",
        localDescription: { sdp: "v=0" },
        addTrack() {},
        createDataChannel: () => ({ close() {} }),
        createOffer: async () => ({ type: "offer", sdp: "v=0" }),
        setLocalDescription: async () => {},
        close() {},
      }) as unknown as RTCPeerConnection,
      request: async () => {
        throw new ApiError("Live calls use your own OpenAI key. Add it in settings → API keys.", 409, { needsKey: true });
      },
      stopRemote: () => {},
    });
    setCallMode("live");
    await startLiveCall({ botId: bot.id, threadId: bot.threadId });
    const button = render(createElement(CallButton, { bot }));
    expect(button).toContain("Live calls use your own OpenAI key. Add it in settings → API keys.");
    expect(button).toContain(">Open API keys</button>");
    expect(button).toMatch(/aria-expanded="true" aria-controls="[^"]+"[^>]*aria-label="Live call with Atlas"/);
    const popup = /<div id="([^"]+)" data-call-popover=""/.exec(button);
    expect(button).toContain(`aria-controls="${popup![1]}"`);
    expect(render(createElement(CallButton, { bot: { ...bot, id: "juniper" } }))).not.toContain("OpenAI key");
    dismissStartPrompt("juniper");
    expect(render(createElement(CallButton, { bot }))).toContain("Open API keys");
    dismissStartPrompt(bot.id);
    expect(render(createElement(CallButton, { bot }))).not.toContain("OpenAI key");
  });

  it("leaves a Live call to the call bar, and Take turns is a bar under the chat", async () => {
    vi.stubGlobal("window", { takoDesktop: { speechStop: vi.fn(async () => {}) } });
    configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
    void startLiveCall({ botId: bot.id, threadId: bot.threadId });
    expect(render(createElement(CallOverlay, { bot }))).toBe("");

    resetLiveMedia();
    configureLiveMedia({ getUserMedia: () => Promise.reject(new Error("No microphone")) });
    await startLiveCall({ botId: bot.id, threadId: bot.threadId });
    startCall(bot.id);
    const html = render(createElement(CallOverlay, { bot }));
    expect(html).toContain("data-voice-call");
  });
});
