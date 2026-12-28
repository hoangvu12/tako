// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { useServerBehindHint } from "@/lib/server-behind";
import { useUpdateDigest } from "@/lib/update-digest";
import { resetServerCompat } from "@/lib/server-compat";
import { noteSignedInWith } from "@/lib/signed-in-server";
import { usePlaceCompat } from "@/mobile/connection/phone-update";
import { forgetAnswers } from "./kept-answers";

const DESCRIPTION = "/.well-known/tako/environment", CHECK = "/api/updates/check";
let root: Root, asked: string[], minMobile: number, lastUpdate: object | null, isCheckAnswered: boolean;
const timesAsked = (path: string) => asked.filter((one) => one === path).length;

const PhoneHome = ({ place }: { place: string | null }) => usePlaceCompat(place);
const Notice = () => {
  const hint = useServerBehindHint();
  return hint && createElement("p", null, hint.text, hint.action && createElement("button", null, hint.action.label));
};
const RolledBack = () => {
  const update = useUpdateDigest();
  return update && createElement("button", { onClick: update.seen }, update.line);
};
const shown = () => document.body.textContent;
const wait = () => act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
async function open(screen: Parameters<Root["render"]>[0]) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(screen); });
}
const leave = async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; await wait(); };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setLocale("en");
  forgetAnswers();
  resetServerCompat();
  [asked, minMobile, isCheckAnswered, lastUpdate] = [[], 99, true, null];
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path);
    if (path === DESCRIPTION) return Response.json({ version: "1.0.0", capabilities: { api: 0, minMobile } });
    if (path === "/api/updates/digest") return Response.json({ digest: lastUpdate });
    if (path === "/api/updates/digest/seen") { lastUpdate = null; return Response.json({ ok: true }); }
    if (path === CHECK && isCheckAnswered) return Response.json({ current: "1.0.0", install: "npm", available: true, latest: "1.1.0", command: "tako update" });
    return Response.json({ error: "no answer" }, { status: 502 });
  });
});
afterEach(async () => {
  await leave();
  Object.assign(window, { takoDesktop: undefined });
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a phone app too old for its server", () => {
  it("is told so at once when the home list opens again, without asking again", async () => {
    await open(createElement(PhoneHome, { place: "one" }));
    await wait();
    expect(shown()).toBe("phone_old");
    await leave();
    await open(createElement(PhoneHome, { place: "one" }));
    expect(shown()).toBe("phone_old");
    await wait();
    expect(timesAsked(DESCRIPTION)).toBe(1);
  });

  it("is judged anew by another server", async () => {
    await open(createElement(PhoneHome, { place: "one" }));
    await wait();
    await leave();
    minMobile = 1;
    noteSignedInWith("another server's sign-in");
    await open(createElement(PhoneHome, { place: "two" }));
    expect(shown()).toBe("ok");
    await wait();
    expect(shown()).toBe("ok");
    expect(timesAsked(DESCRIPTION)).toBe(2);
  });

  it("asks nothing while no server is chosen", async () => {
    await open(createElement(PhoneHome, { place: null }));
    await wait();
    expect(shown()).toBe("ok");
    expect(asked).toEqual([]);
  });
});

describe("the line about a server older than the app", () => {
  beforeEach(() => { Object.assign(window, { takoDesktop: { app: { version: "1.1.0", ownPage: false } } }); });

  it("offers the update command, and does so at once when it is shown again", async () => {
    await open(createElement(Notice));
    await wait();
    expect(document.querySelector("button")).not.toBeNull();
    await leave();
    await open(createElement(Notice));
    expect(document.querySelector("button")).not.toBeNull();
    await wait();
    expect(timesAsked(CHECK)).toBe(1);
  });

  it("still says so without a command when the check gets no answer", async () => {
    isCheckAnswered = false;
    await open(createElement(Notice));
    await wait();
    expect(shown()).not.toBe("");
    expect(document.querySelector("button")).toBeNull();
  });
});

describe("the line after an update that was rolled back", () => {
  it("stays until the person closes it, and does not come back", async () => {
    lastUpdate = { kind: "rolled_back", version: "1.1.0", at: 1 };
    await open(createElement(RolledBack));
    await wait();
    expect(document.querySelector("button")).not.toBeNull();
    await leave();
    await open(createElement(RolledBack));
    await wait();
    await act(async () => { document.querySelector("button")!.click(); });
    expect(document.querySelector("button")).toBeNull();
    await leave();
    await open(createElement(RolledBack));
    await wait();
    expect(document.querySelector("button")).toBeNull();
  });

  it("is not shown for an update that went well, which counts as seen", async () => {
    lastUpdate = { kind: "updated", version: "1.1.0", at: 1 };
    await open(createElement(RolledBack));
    await wait();
    expect(document.querySelector("button")).toBeNull();
    expect(lastUpdate).toBeNull();
  });
});
