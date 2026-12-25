// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useNotificationAvatars } from "./notification-avatars";
import type { MobilePlatform, NotificationAvatar } from "./platform";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("fetches a photo missed while the connection was down once it is back, and then leaves it alone", async () => {
  vi.useFakeTimers();
  let drawn = "";
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: (picture: { kind?: string }) => { drawn = picture.kind ?? "mark"; } } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(() => `data:image/png;base64,${drawn}`);
  vi.stubGlobal("createImageBitmap", async () => ({ kind: "photo", width: 10, height: 10 }));
  vi.stubGlobal("Image", class { onload?: () => void; set src(_url: string) { queueMicrotask(() => this.onload?.()); } });
  let photoReads = 0, online = false;
  vi.stubGlobal("fetch", async () => { photoReads++; if (!online) throw new TypeError("Failed to fetch"); return new Response("photo"); });

  let phone: NotificationAvatar[] = [];
  const saved = new Map<string, string>();
  const platform = {
    cacheNotificationAvatars: async (avatars: NotificationAvatar[]) => { phone = avatars; },
    prefs: { get: async (key: string) => saved.get(key) ?? null, set: async (key: string, value: string) => { saved.set(key, value); } },
  } as unknown as MobilePlatform;
  const bots = [{ id: "nova", name: "Nova", color: "green" as const, avatarUrl: "/api/attachments/nova.png" }];
  const Phone = ({ connected }: { connected: boolean }) => { useNotificationAvatars(platform, bots, connected); return null; };
  const root = createRoot(document.createElement("div"));
  const show = async (connected: boolean) => {
    act(() => root.render(createElement(Phone, { connected })));
    await vi.advanceTimersByTimeAsync(5_000);
  };
  await show(true);
  expect(phone).toEqual([{ botId: "nova", png: "mark" }]);
  await show(false);
  online = true;
  await show(true);
  expect(phone).toEqual([{ botId: "nova", png: "photo" }]);
  const reads = photoReads;
  await show(false);
  await show(true);
  expect(photoReads).toBe(reads);
  act(() => root.unmount());
});
