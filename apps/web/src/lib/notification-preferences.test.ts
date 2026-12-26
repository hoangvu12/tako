import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react", () => ({
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => boolean) => snapshot(),
}));

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => values.set(key, value)),
  };
}

let local: ReturnType<typeof memoryStorage>;

beforeEach(() => {
  vi.resetModules();
  local = memoryStorage();
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("window", new EventTarget());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notification sounds preference", () => {
  it("defaults on and ignores malformed values without writing anything", async () => {
    const preference = await import("./notification-preferences");
    expect(preference.useNotificationSounds()).toBe(true);
    expect(preference.notificationSoundsEnabled()).toBe(true);
    for (const value of ["", "false", "broken", "1"]) {
      local.setItem(preference.NOTIFICATION_SOUNDS_KEY, value);
      expect(preference.useNotificationSounds()).toBe(true);
    }
    local.setItem.mockClear();
    preference.useNotificationSounds();
    expect(local.setItem).not.toHaveBeenCalled();
  });

  it("follows another window's choice after Settings has unmounted", async () => {
    const preference = await import("./notification-preferences");
    preference.setNotificationSounds(false);
    expect(preference.notificationSoundsEnabled()).toBe(false);
    local.setItem(preference.NOTIFICATION_SOUNDS_KEY, "1");
    expect(preference.notificationSoundsEnabled()).toBe(true);
  });
});

describe("finished-work notifications preference", () => {
  it("defaults on and persists changes", async () => {
    let preference = await import("./notification-preferences");
    expect(preference.finishedNotificationsEnabled()).toBe(true);
    preference.setFinishedNotifications(false);
    expect(local.getItem(preference.FINISHED_NOTIFICATIONS_KEY)).toBe("0");
    expect(preference.useFinishedNotifications()).toBe(false);
    vi.resetModules();
    preference = await import("./notification-preferences");
    expect(preference.finishedNotificationsEnabled()).toBe(false);
    preference.setFinishedNotifications(true);
    expect(local.getItem(preference.FINISHED_NOTIFICATIONS_KEY)).toBe("1");
    expect(preference.finishedNotificationsEnabled()).toBe(true);
  });
});
