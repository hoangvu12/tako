// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { initialState, reducer, StoreContext, type Action, type ConfigStatus } from "@/state/store";
import { InitialsAvatar } from "./Avatar";
import { framingOnPicture, keptSquare, profilePhotoFileProblem, profilePhotoSizeProblem, type PhotoFraming } from "./profile-photo";
import { ProfileDialog } from "./ProfileSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const photo = "/api/attachments/5f0c2b1e-8a43-4c1d-9e7a-2b6f1d3c4e5a.webp";
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a picture chosen as the photo", () => {
  it("is a PNG, JPEG, GIF or WebP of at most 10 MB", () => {
    expect(profilePhotoFileProblem({ type: "image/jpeg", size: 2_000_000 })).toBeNull();
    expect(profilePhotoFileProblem({ type: "image/webp; charset=binary", size: 10 * 1024 * 1024 })).toBeNull();
    expect(profilePhotoFileProblem({ type: "image/svg+xml", size: 900 })).toBe("settings.profile.avatar.invalidType");
    expect(profilePhotoFileProblem({ type: "image/heic", size: 900 })).toBe("settings.profile.avatar.invalidType");
    expect(profilePhotoFileProblem({ type: "image/png", size: 10 * 1024 * 1024 + 1 })).toBe("settings.profile.avatar.tooLarge");
  });

  it("is neither too small to crop nor too large to decode", () => {
    expect(profilePhotoSizeProblem(64, 64)).toBeNull();
    expect(profilePhotoSizeProblem(8192, 300)).toBeNull();
    expect(profilePhotoSizeProblem(63, 400)).toBe("settings.profile.avatar.tooSmall");
    expect(profilePhotoSizeProblem(400, 8193)).toBe("settings.profile.avatar.tooLargeDimensions");
  });

  it("fills the round window however far it is dragged or zoomed", () => {
    const wide = { naturalWidth: 1200, naturalHeight: 800 };
    const kept = (framing: PhotoFraming) => Object.values(keptSquare(wide, framingOnPicture(wide, framing))).map((pixels) => Math.abs(Math.round(pixels)));
    expect(kept({ x: 9, y: 9, zoom: 1 }), "left, top and side, in pixels").toEqual([400, 0, 800]);
    expect(kept({ x: -9, y: -9, zoom: 2 })).toEqual([0, 0, 400]);
    expect(framingOnPicture(wide, { x: 0.5, y: 0.5, zoom: 0.2 }).zoom).toBe(1);
  });
});

it("a stored photo that is gone falls back to the initials", async () => {
  await act(async () => root.render(createElement(InitialsAvatar, { initials: "AL", avatarUrl: photo })));
  const image = host.querySelector("img")!;
  expect(image.getAttribute("src")).toBe(photo);
  await act(async () => image.dispatchEvent(new Event("error")));
  expect(host.querySelector("img")).toBeNull();
  expect(host.textContent).toBe("AL");
});

describe("About you", () => {
  const ada = { name: "Ada", email: "ada@example.com", aboutMe: "I bake." };
  const onClose = vi.fn();
  let sent: unknown[];
  let dispatch: (action: Action) => void;
  let answer: () => Response;

  function Shown({ profile }: { profile: ConfigStatus["profile"] }) {
    const [state, send] = useReducer(reducer, { ...initialState, config: { profile } as ConfigStatus });
    dispatch = send;
    const store = { state, dispatch: send, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    return createElement(StoreContext.Provider, { value: store }, createElement(ProfileDialog, { onClose }));
  }
  const open = (profile: ConfigStatus["profile"] = ada) => act(async () => root.render(createElement(Shown, { profile })));
  const button = (label: string) => [...document.querySelectorAll("button")].findLast((candidate) => candidate.textContent === label);
  const press = (label: string) => act(async () => button(label)!.click());
  const field = (label: string) => [...document.querySelectorAll("label")].find((candidate) => candidate.textContent!.startsWith(label))!
    .querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
  const type = (label: string, value: string) => act(async () => {
    const target = field(label);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), "value")!.set!.call(target, value);
    target.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent);

  beforeEach(() => {
    onClose.mockReset();
    sent = [];
    answer = () => new Response(JSON.stringify({ profile: ada }));
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (path !== "/api/config") return new Response("{}");
      sent.push(JSON.parse(String(init!.body)));
      return answer();
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves everything that changed at once, and nothing else, then closes", async () => {
    await open({ ...ada, avatarUrl: photo });
    expect(button("Save")!.disabled).toBe(true);
    await type("Name", " Ada L ");
    await type("What your bots should know about you", "I bake bread.");
    await press("Save");
    expect(sent).toEqual([{ profile: { name: "Ada L", aboutMe: "I bake bread." } }]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("removes the photo only with Save", async () => {
    await open({ ...ada, avatarUrl: photo });
    await press("Remove photo");
    expect(document.querySelector(`img[src="${photo}"]`)).toBeNull();
    expect(button("Remove photo")).toBeUndefined();
    expect(sent).toEqual([]);
    await press("Save");
    expect(sent).toEqual([{ profile: { avatarUrl: "" } }]);
  });

  it("stays open with what was typed when the save fails", async () => {
    answer = () => new Response(JSON.stringify({ error: "disk full" }), { status: 500 });
    await open();
    await type("Name", "Ada L");
    await press("Save");
    expect(alerts()).toEqual(["Could not save. Your changes are still here."]);
    expect(field("Name").value).toBe("Ada L");
    expect(onClose).not.toHaveBeenCalled();
    answer = () => new Response(JSON.stringify({ profile: ada }));
    await press("Save");
    expect(sent).toHaveLength(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("can't be saved with an address that isn't one, and can with none", async () => {
    await open();
    await type("Email", "not-an-email");
    expect(button("Save")!.disabled).toBe(true);
    await act(async () => { field("Email").dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(alerts()).toEqual(["Use an email address like you@example.com."]);
    await type("Email", "");
    expect(alerts()).toEqual([]);
    await press("Save");
    expect(sent).toEqual([{ profile: { email: "" } }]);
  });

  it("follows a change made elsewhere until the person types in that box", async () => {
    await open();
    await type("Name", "Ada L");
    await act(async () => dispatch({ type: "profileSaved", profile: { name: "Elsewhere", aboutMe: "I bake. I also run." } }));
    expect(field("Name").value).toBe("Ada L");
    expect(field("What your bots should know about you").value).toBe("I bake. I also run.");
    await press("Save");
    expect(sent).toEqual([{ profile: { name: "Ada L" } }]);
  });

  it("asks before throwing changes away, and closes at once without any", async () => {
    await open();
    await press("Cancel");
    expect(onClose).toHaveBeenCalledOnce();
    onClose.mockReset();
    await type("Name", "Ada L");
    await press("Cancel");
    await press("Keep editing");
    expect(onClose).not.toHaveBeenCalled();
    expect(field("Name").value).toBe("Ada L");
    await press("Cancel");
    await press("Discard");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
