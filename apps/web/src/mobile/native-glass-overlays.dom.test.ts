// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Toast } from "@/components/ui/Toast";
import type { PhoneBridge } from "@/lib/phone-bridge";
import { ConnectionPill } from "./connection/ConnectionProblem";
import type { GlassBridge, GlassEvent } from "./native-glass";
import { PlatformContext, webPlatform, type MobilePlatform } from "./platform";
import { ImageViewer } from "./viewers/ImageViewer";
import { ViewerNote } from "./viewers/ViewerNote";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => { root!.unmount(); });
    root = null;
  }
  document.body.innerHTML = "";
  delete document.documentElement.dataset.skin;
  vi.restoreAllMocks();
});

function makeGlass() {
  const listeners = new Set<(event: GlassEvent) => void>();
  const viewer = vi.fn();
  const pill = vi.fn();
  const pullRefresh = vi.fn();
  const bridge: GlassBridge = {
    update: vi.fn(),
    setText: vi.fn(),
    setAvatar: vi.fn(),
    focus: vi.fn(),
    blur: vi.fn(),
    clear: vi.fn(),
    slide: vi.fn(),
    viewer,
    pill,
    pullRefresh,
    onEvent: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  const emit = (event: GlassEvent) => {
    for (const listener of listeners) listener(event);
  };
  const platform: MobilePlatform = { ...webPlatform(), kind: "ios", native: true, glass: bridge };
  return { platform, viewer, pill, pullRefresh, emit };
}

function mount(node: ReactNode, platform: MobilePlatform) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(createElement(PlatformContext.Provider, { value: platform }, node));
  });
  return host;
}

describe("native Liquid Glass overlays", () => {

  it("routes Toast with Undo action and dismiss events through the native Liquid Glass pill", () => {
    const { platform, pill, emit } = makeGlass();
    const onUndo = vi.fn();
    const onDone = vi.fn();
    mount(createElement(Toast, { text: "Message deleted", action: { label: "Undo", onClick: onUndo }, onDone }), platform);

    const lastCall = pill.mock.calls.at(-1);
    expect(lastCall?.[0]).toBe("bottom");
    const spec = lastCall?.[1] as { id: string; text: string; actionLabel?: string; dismissible?: boolean };
    expect(spec.text).toBe("Message deleted");
    expect(spec.actionLabel).toBe("Undo");
    expect(spec.dismissible).toBe(true);

    act(() => { emit({ type: "pillTap", slot: "bottom", id: spec.id, kind: "action" }); });
    expect(onUndo).toHaveBeenCalledTimes(1);

    act(() => { emit({ type: "pillTap", slot: "bottom", id: spec.id, kind: "dismiss" }); });
    expect(onDone).toHaveBeenCalledTimes(1);
  });


});
