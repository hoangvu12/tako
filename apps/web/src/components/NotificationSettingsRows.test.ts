// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { finishedNotificationsEnabled, notificationSoundsEnabled, setFinishedNotifications, setNotificationSounds } from "@/lib/notification-preferences";
import { chooseSound, chosenSound } from "@/lib/ui-sounds";
import { NotificationRows } from "./NotificationSettingsRows";

let root: Root | undefined;
let container: HTMLDivElement;
let permission: NotificationPermission;
let played: string[];
const readPermission = vi.fn(() => permission);
const requestPermission = vi.fn(async (): Promise<NotificationPermission> => "granted");

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setFinishedNotifications(true);
  setNotificationSounds(true);
  played = [];
  permission = "granted";
  setLocale("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Notification", { get permission() { return readPermission(); }, requestPermission });
  vi.stubGlobal("Audio", class {
    src = "";
    volume = 1;
    pause() {}
    async play() { played.push(this.src); }
  });
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const toggle = () => container.querySelector<HTMLButtonElement>('[role="switch"]')!;
const mount = async () => { await act(async () => root!.render(createElement(StrictMode, null, createElement(NotificationRows)))); };
const resume = async (event: "visibilitychange" | "focus") => {
  await act(async () => (event === "focus" ? window : document).dispatchEvent(new Event(event)));
};

it.each(["visibilitychange", "focus"] as const)("follows a permission changed in the browser on %s, without asking", async (event) => {
  await mount();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  permission = "denied";
  await resume(event);
  expect(toggle().disabled).toBe(true);
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(container.textContent).toContain("Notifications are blocked for this site");
  permission = "granted";
  await resume(event);
  expect(toggle().disabled).toBe(false);
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(requestPermission).not.toHaveBeenCalled();
  expect(finishedNotificationsEnabled()).toBe(true);
});

it("asks the browser only from the switch, and turns finished notices on once allowed", async () => {
  permission = "default";
  setFinishedNotifications(false);
  await mount();
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(requestPermission).not.toHaveBeenCalled();
  await act(async () => toggle().click());
  expect(requestPermission).toHaveBeenCalledOnce();
  expect(finishedNotificationsEnabled()).toBe(true);

  requestPermission.mockResolvedValueOnce("denied");
  setFinishedNotifications(false);
  permission = "default";
  await resume("focus");
  await act(async () => toggle().click());
  expect(finishedNotificationsEnabled()).toBe(false);
  expect(toggle().disabled).toBe(true);
});

it("keeps a muted device muted when permission is granted elsewhere, and toggles without asking once allowed", async () => {
  setFinishedNotifications(false);
  await mount();
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  await act(async () => toggle().click());
  expect(requestPermission).not.toHaveBeenCalled();
  expect(finishedNotificationsEnabled()).toBe(true);
});

it("ignores hidden pages and stops listening once unmounted", async () => {
  await mount();
  permission = "denied";
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await resume("focus");
  expect(toggle().disabled).toBe(false);
  await act(async () => root!.unmount());
  root = undefined;
  readPermission.mockClear();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await resume("visibilitychange");
  await resume("focus");
  expect(readPermission).not.toHaveBeenCalled();
});

const soundMenu = () => container.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Notification sound"]')!;
const pickSound = async (name: string) => {
  await act(async () => soundMenu().click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((entry) => entry.textContent === name)!;
  await act(async () => option.click());
};

it("turns the sound menu off while this device may not show notifications, and back on once it may", async () => {
  permission = "denied";
  await mount();
  expect(soundMenu().disabled).toBe(true);
  expect(container.textContent).toContain("Sounds play only with notifications on this device.");
  permission = "granted";
  await resume("focus");
  expect(soundMenu().disabled).toBe(false);
  expect(container.textContent).not.toContain("Sounds play only with notifications");
});

it("keeps the sound menu for approvals and questions while finished notices are off", async () => {
  setFinishedNotifications(false);
  await mount();
  expect(soundMenu().disabled).toBe(false);
});

it("silences notifications with None, and a sound picked after it turns them back on and is heard once", async () => {
  chooseSound("chime-a");
  await mount();
  expect(soundMenu().textContent).toBe("Chime A");
  await pickSound("None");
  expect(soundMenu().textContent).toBe("None");
  expect(notificationSoundsEnabled()).toBe(false);
  expect(played).toEqual([]);
  await pickSound("Tick");
  expect(soundMenu().textContent).toBe("Tick");
  expect(notificationSoundsEnabled()).toBe(true);
  expect(chosenSound()).toBe("tick");
  expect(played).toHaveLength(1);
});

it("reads None on a device that was muted with the old switch", async () => {
  localStorage.setItem("dusk-notification-sounds", "0");
  await mount();
  expect(soundMenu().textContent).toBe("None");
});

it("shows this device's switch in the desktop app on a Mac", async () => {
  vi.stubGlobal("duskDesktop", { platform: "darwin" });
  await mount();
  expect(container.querySelector('[role="switch"][aria-label="Tell me when a bot finishes"]')).not.toBeNull();
});
