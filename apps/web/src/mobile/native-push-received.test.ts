import { afterEach, expect, it, vi } from "vite-plus/test";

const push = vi.hoisted(() => {
  const removed = vi.fn(async () => {});
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  return {
    removed, listeners,
    plugin: {
      addListener: vi.fn(async (event: string, listener: (event: unknown) => void) => {
        listeners.set(event, [...listeners.get(event) ?? [], listener]);
        return { remove: removed };
      }),
      checkPermissions: vi.fn(async () => ({ receive: "granted" })),
      requestPermissions: vi.fn(async () => ({ receive: "granted" })),
      register: vi.fn(async () => {}),
    },
  };
});
vi.mock("../../../mobile/node_modules/@capacitor/push-notifications", () => ({ PushNotifications: push.plugin }));
vi.mock("../../../mobile/node_modules/@capacitor/core", async (actual) => {
  const real = await actual<typeof import("../../../mobile/node_modules/@capacitor/core")>();
  return {
    ...real,
    registerPlugin: (name: string) => name === "TakoPushSetup" ? { configured: async () => ({ configured: true }) } : real.registerPlugin(name),
    Capacitor: { ...real.Capacitor, getPlatform: () => "android", isPluginAvailable: (name: string) => name === "TakoPushSetup", isNativePlatform: () => true },
  };
});
vi.mock("../../../mobile/node_modules/@capacitor/app", () => ({ App: {
  getInfo: vi.fn(async () => ({ version: "9.9.9" })), getLaunchUrl: vi.fn(async () => ({ url: "" })), addListener: vi.fn(async () => ({ remove: async () => {} })),
} }));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("adds one native listener per subscriber, hands it the chat a push names, and removes it when asked", async () => {
  const { nativePlatform } = await import("../../../mobile/src/native-platform");
  vi.stubGlobal("window", { fetch: vi.fn() });
  const platform = await nativePlatform();
  const before = push.plugin.addListener.mock.calls.filter(([event]) => event === "pushNotificationReceived").length;
  const heard: unknown[] = [];
  const stop = platform.onPushReceived!((target) => heard.push(target));
  await Promise.resolve();
  expect(push.plugin.addListener.mock.calls.filter(([event]) => event === "pushNotificationReceived")).toHaveLength(before + 1);
  for (const listener of push.listeners.get("pushNotificationReceived") ?? []) {
    listener({ data: { aps: {}, tako: { kind: "done", botId: "two", threadId: "two-task", id: "n-1" } } });
    listener({ data: { aps: { "content-available": 1 }, tako: { kind: "read", botId: "two", threadId: "two-task", ids: "n-1" } } });
  }
  expect(heard).toEqual([{ threadId: "two-task", botId: "two" }]);
  stop();
  await vi.waitFor(() => expect(push.removed).toHaveBeenCalledTimes(1));
});
