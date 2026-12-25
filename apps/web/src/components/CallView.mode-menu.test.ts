import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ liveCall: null as AppState["liveCall"] }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({
      state: {
        ...original.initialState,
        liveCall: fixture.liveCall,
        config: {
          tts: { configured: true, ready: true, voice: "v" },
          live: { configured: true, voice: "marin", readTypedReplies: true, idleMinutes: 5 },
        } as AppState["config"],
      },
      dispatch: vi.fn(),
    }),
  };
});
vi.mock("./DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: true, engine: "apple-speech", onDevice: true } }, ready: true }),
}));

import { CallButton } from "./CallView";
import { setCallMode } from "@/lib/call-mode";
import { currentCall, endCall, startCall } from "@/lib/call";
import { configureLiveMedia, liveMedia, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";

type ElementProps = { children?: ReactNode; onClick?: () => void; [key: string]: unknown };
function findElement(tree: ReactNode, match: (props: ElementProps) => boolean): ReactElement<ElementProps> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<ElementProps>(child)) continue;
    if (match(child.props)) return child;
    const found = findElement(child.props.children, match);
    if (found) return found;
  }
}

const bot: Bot = {
  id: "atlas", threadId: "thread-atlas", name: "Atlas", title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], voice: "v",
  modelSelection: { instanceId: "claude", model: "m" },
};
const phoneCall: NonNullable<AppState["liveCall"]> = {
  callId: "c9", botId: "juniper", threadId: "t9", client: "ios", voice: "marin", startedAt: 0, status: "live",
};

function renderButton(): string {
  return renderToStaticMarkup(createElement(CallButton, { bot }));
}

function pressPhone() {
  let tree: ReactNode = null;
  function Capture() {
    tree = CallButton({ bot });
    return tree;
  }
  renderToStaticMarkup(createElement(Capture));
  const phone = findElement(tree, (props) => typeof props["aria-label"] === "string" && /Atlas/.test(props["aria-label"] as string));
  if (!phone) throw new Error("no phone button");
  phone.props.onClick?.();
}

beforeEach(() => {
  fixture.liveCall = null;
  vi.stubGlobal("window", { takoDesktop: { speechStart: vi.fn(), speechStop: vi.fn(async () => {}) } });
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
});
afterEach(() => {
  setCallMode("turns");
  resetLiveMedia();
  endCall();
  vi.unstubAllGlobals();
});

describe("the call button", () => {
  it("starts a Live call through the Live media, not the take-turns overlay", () => {
    setCallMode("live");
    pressPhone();
    expect(liveMedia()).toMatchObject({ phase: "starting", botId: "atlas", threadId: "thread-atlas" });
  });

  it("hangs up this window's Live call", () => {
    setCallMode("live");
    void startLiveCall({ botId: "atlas", threadId: "thread-atlas" });
    pressPhone();
    expect(liveMedia().phase).toBe("idle");
    expect(currentCall()).toBeNull();
  });

  it("is not there in Live mode while another device holds the Live line, on any bot", () => {
    setCallMode("live");
    expect(renderButton()).toContain('aria-label="Live call with Atlas"');
    fixture.liveCall = phoneCall;
    expect(renderButton()).toBe("");
    fixture.liveCall = { ...phoneCall, status: "ended", endReason: "hung-up" };
    expect(renderButton()).toContain('aria-label="Live call with Atlas"');
  });

  it("keeps Take turns while another device holds the Live line", () => {
    setCallMode("turns");
    fixture.liveCall = phoneCall;
    expect(renderButton()).toContain('aria-label="Call Atlas"');
    pressPhone();
    expect(currentCall()).toBe("atlas");
    expect(liveMedia().phase).toBe("idle");
    expect(renderButton()).toContain('aria-label="Hang up on Atlas"');
  });

  it("keeps a running Take-turns call's Hang up when a phone takes the Live line, in either mode", () => {
    startCall("atlas");
    fixture.liveCall = phoneCall;
    for (const mode of ["turns", "live"] as const) {
      setCallMode(mode);
      expect(renderButton()).toContain('aria-label="Hang up on Atlas"');
    }
  });

  it("tells a blocked microphone on a server's page who blocked it", async () => {
    for (const [pageMic, notice] of [
      ["allowed", "Allow microphone access for this app in your computer's privacy settings"],
      ["refused", "Open it in your web browser to make the live call."],
    ] as const) {
      resetLiveMedia();
      configureLiveMedia({
        getUserMedia: async () => { throw new DOMException("denied", "NotAllowedError"); },
        capabilities: () => ({ dictation: { available: false, engine: "none", onDevice: false, reasonCode: "remote-server" } }) as DesktopCapabilities,
        pageMicrophone: async () => pageMic,
      });
      setCallMode("live");
      pressPhone();
      await vi.waitFor(() => expect(liveMedia().phase).toBe("failed"));
      expect(liveMedia().notice, pageMic).toContain(notice);
    }
  });
});
