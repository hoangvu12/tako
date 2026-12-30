// @vitest-environment happy-dom
import { act, createElement, StrictMode, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type AppState } from "@/state/store";
import { mounted } from "@/testing/mounted";
import { ClaudeSignIn } from "./ClaudeSignIn";
import { DeviceSignIn } from "./DeviceSignIn";
import { AddAccount } from "./EngineAccounts";
import { ManagedEngineSetup } from "./ManagedEngineSetup";

interface Asked { to: string; body: unknown }
interface Answer { body: object; status?: number }

let asked: Asked[], answers: Answer[], dispatched: unknown[], refreshed: string[];
const openExternal = vi.fn(async (_link: string): Promise<void> => {}), copyText = vi.fn(async (_text: string) => true);
const soon = () => new Date(Date.now() + 600_000).toISOString();
const lines = () => document.body.textContent!;
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const words = () => buttons().map((one) => one.textContent);
const settled = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });
const press = async (name: string) => {
  const button = buttons().find((one) => one.textContent === name || one.getAttribute("aria-label") === name);
  if (!button) throw new Error(`no ${name}: ${words().join(" | ")}`);
  await act(async () => { button.click(); });
  await settled();
};
const type = (field: HTMLInputElement, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const send = async () => { await act(async () => { document.querySelector("form")!.requestSubmit(); }); await settled(); };
const alert = () => document.querySelector('[role="alert"]')?.textContent;

async function show(screen: ReactNode) {
  const value = {
    state: { ...initialState } as AppState, dispatch: (action: unknown) => { dispatched.push(action); }, flushBotPatches: async () => null,
    refreshInstances: async () => { refreshed.push("engines"); }, refreshModels: async (id: string) => { refreshed.push(`models of ${id}`); },
  };
  await mounted(createElement(BotEditorStore, { value: value as never, children: screen }));
  await settled();
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  setLocale("en");
  asked = []; answers = []; dispatched = []; refreshed = [];
  openExternal.mockReset().mockResolvedValue(undefined);
  copyText.mockReset().mockResolvedValue(true);
  vi.stubGlobal("takoDesktop", { openExternal, copyText });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, search } = new URL(String(input), "http://app");
    asked.push({ to: `${init?.method ?? "GET"} ${pathname}${search}`, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const { body, status } = answers.shift() ?? { body: {} };
    return Response.json(body, { status });
  });
  return () => { vi.useRealTimers(); vi.unstubAllGlobals(); };
});

describe("signing in to Claude with a code to paste", () => {
  const waiting = () => ({ phase: "waiting", flowId: "flow-one", authorizationUrl: "https://claude.ai/oauth/authorize?code=true", expiresAt: soon() });
  const paste = async (code: string) => { await type(document.querySelector("input")!, code); await send(); };

  it("treats a code Claude Code accepts as the sign-in: no status request after it, models refreshed", async () => {
    const onDone = vi.fn();
    answers = [{ body: { auth: waiting() } }, { body: { ok: true } }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude", onDone }));
    await press("Sign in to Claude");
    expect(openExternal).toHaveBeenCalledWith("https://claude.ai/oauth/authorize?code=true");
    await paste(" alice-12345678 ");
    expect(asked).toEqual([
      { to: "POST /api/instances/claude/auth/start", body: undefined },
      { to: "POST /api/instances/claude/auth/complete", body: { flowId: "flow-one", code: "alice-12345678" } },
    ]);
    expect(refreshed).toEqual(["engines", "models of claude"]);
    expect(onDone).toHaveBeenCalledWith(true);
    expect(document.querySelector("form")).toBeNull();
  });

  it("ends the flow with Claude Code's own words when it refuses the code, and offers to try again", async () => {
    const refused = "Anthropic did not accept that code. Start sign-in again and paste the whole code it shows.";
    answers = [{ body: { auth: waiting() } }, { body: { error: refused }, status: 500 }, { body: { auth: { ...waiting(), phase: "failed" } } }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude" }));
    await press("Sign in to Claude");
    await paste("bad-12345678");
    expect(lines()).toContain(refused);
    expect(document.querySelector("form")).toBeNull();
    expect(words()).toContain("Try again");
  });

  it("keeps the flow open after a code Claude Code never took, so a typo can be fixed", async () => {
    const unread = "Paste the whole code shown on Anthropic's page after signing in.";
    answers = [{ body: { auth: waiting() } }, { body: { error: unread }, status: 500 }, { body: { auth: waiting() } }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude" }));
    await press("Sign in to Claude");
    await paste("half-a-code");
    expect(alert()).toBe(unread);
    expect(document.querySelector("input")!.value).toBe("half-a-code");
  });

  it("ends the sign-in when the person cancels", async () => {
    answers = [{ body: { auth: waiting() } }, { body: {} }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude" }));
    await press("Sign in to Claude");
    await press("Cancel");
    expect(asked.at(-1)).toEqual({ to: "POST /api/instances/claude/auth/cancel", body: { flowId: "flow-one" } });
    expect(document.querySelector("form")).toBeNull();
    expect(words()).toEqual(["Sign in to Claude"]);
  });

  it("says so when cancelling fails and keeps the sign-in, so it can be cancelled again", async () => {
    const onDone = vi.fn(), refused = "Tako is restarting. Try again in a moment.";
    answers = [{ body: { auth: waiting() } }, { body: { error: refused }, status: 500 }, { body: {} }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude", onDone }));
    await press("Sign in to Claude");
    await press("Cancel");
    expect(alert()).toBe(refused);
    expect(onDone).not.toHaveBeenCalled();
    await press("Cancel");
    expect(onDone).toHaveBeenCalledWith(false);
    expect(document.querySelector("form")).toBeNull();
  });

  it("counts a sign-in the server no longer has as cancelled", async () => {
    answers = [{ body: { auth: waiting() } }, { body: { error: "This sign-in expired." }, status: 404 }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude" }));
    await press("Sign in to Claude");
    await press("Cancel");
    expect(document.querySelector("form")).toBeNull();
    expect(alert()).toBeUndefined();
  });

  it("ends the sign-in when the code expires", async () => {
    answers = [{ body: { auth: waiting() } }];
    await show(createElement(ClaudeSignIn, { instanceId: "claude" }));
    await press("Sign in to Claude");
    await act(async () => { await vi.advanceTimersByTimeAsync(601_000); });
    expect(document.querySelector("form")).toBeNull();
    expect(words()).toEqual(["Try again"]);
  });

  it("starts once on its own when asked, even if its effects run twice", async () => {
    answers = [{ body: { auth: waiting() } }, { body: { auth: waiting() } }];
    await show(createElement(StrictMode, null, createElement(ClaudeSignIn, { instanceId: "claude", autoStart: true })));
    expect(asked).toHaveLength(1);
    expect(openExternal).toHaveBeenCalledOnce();
  });
});

describe("signing in with a ChatGPT plan", () => {
  const waiting = () => ({ phase: "waiting", flowId: "flow-one", authorizationUrl: "https://auth.openai.com/api/accounts/authorize?state=fixture", expiresAt: soon() });

  it("starts only on request, opens the official page, and refreshes models once signed in", async () => {
    answers = [{ body: { auth: waiting() } }, { body: { auth: { ...waiting(), phase: "succeeded" } } }];
    await show(createElement(DeviceSignIn, { instanceId: "chatgpt", browserPkce: true }));
    expect(asked).toEqual([]);
    await press(words()[0]!);
    expect(openExternal).toHaveBeenCalledWith("https://auth.openai.com/api/accounts/authorize?state=fixture");
    await act(async () => { await vi.advanceTimersByTimeAsync(2_100); });
    expect(asked.map(({ to }) => to)).toEqual(["POST /api/instances/chatgpt/auth/start", "GET /api/instances/chatgpt/auth/status?flowId=flow-one"]);
    expect(refreshed).toEqual(["engines", "models of chatgpt"]);
  });

  it("cancels the same flow and never opens an untrusted authorization URL", async () => {
    answers = [{ body: { auth: { ...waiting(), authorizationUrl: "https://evil.test/login" } } }, { body: {} }];
    await show(createElement(DeviceSignIn, { instanceId: "chatgpt", browserPkce: true }));
    await press(words()[0]!);
    expect(openExternal).not.toHaveBeenCalled();
    expect(document.querySelector("a")).toBeNull();
    await press("Cancel sign-in");
    expect(asked.at(-1)).toEqual({ to: "POST /api/instances/chatgpt/auth/cancel", body: { flowId: "flow-one" } });
    expect(words()).toEqual(["Try again"]);
    expect(refreshed).toEqual([]);
  });
});

describe("signing in to Grok with a code to type there", () => {
  const waiting = () => ({ phase: "waiting", flowId: "grok-flow", authorizationUrl: "https://accounts.x.ai/device", userCode: "WDJB-MJHT", expiresAt: soon() });
  const open = () => show(createElement(DeviceSignIn, { instanceId: "grok", provider: "grok" }));

  it("starts only on request on Grok's own route, and never opens a page on the person's behalf", async () => {
    answers = [{ body: { auth: waiting() } }, { body: { auth: { ...waiting(), phase: "succeeded" } } }];
    await open();
    expect(asked).toEqual([]);
    await press("Sign in to Grok");
    expect(lines()).toContain("WDJB-MJHT");
    expect(openExternal).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_100); });
    expect(asked.map(({ to }) => to)).toEqual(["POST /api/instances/grok/auth/start", "GET /api/instances/grok/auth/status?flowId=grok-flow"]);
    expect(refreshed).toEqual(["engines", "models of grok"]);
  });

  it("cancels the same flow, then offers one action: try again", async () => {
    answers = [{ body: { auth: waiting() } }, { body: { ok: true } }];
    await open();
    await press("Sign in to Grok");
    await press("Cancel sign-in");
    expect(asked.at(-1)).toEqual({ to: "POST /api/instances/grok/auth/cancel", body: { flowId: "grok-flow" } });
    expect(words()).toEqual(["Try again"]);
  });

  it("shows a failed start in one line and offers to try again", async () => {
    answers = [{ body: { error: "Grok is not installed on this server. Install it with xAI's installer (https://x.ai/cli), then try again." }, status: 500 }, { body: { auth: waiting() } }];
    await open();
    await press("Sign in to Grok");
    expect(alert()).toBe("Sign-in could not be completed. Try again, or check the Grok installation.");
    expect(words()).toEqual(["Try again"]);
    await press("Try again");
    expect(asked).toHaveLength(2);
    expect(lines()).toContain("WDJB-MJHT");
  });

  it("ends the sign-in when the code expires before it is used", async () => {
    answers = Array.from({ length: 8 }, () => ({ body: { auth: { ...waiting(), expiresAt: new Date(Date.now() + 5_000).toISOString() } } }));
    await open();
    await press("Sign in to Grok");
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(lines()).not.toContain("WDJB-MJHT");
    expect(words()).toEqual(["Try again"]);
  });
});

describe("signing in to Antigravity with Google", () => {
  const engine = {
    instanceId: "antigravity", driverKind: "antigravityAgent", displayName: "Antigravity", models: { default: "x", options: [] },
    snapshot: { state: "available", authenticated: false }, authentication: { method: "paste-code" },
  };
  const link = (state: string) => `https://accounts.google.com/o/oauth2/auth?response_type=code&state=${state}`;
  const started = (flowId: string): Answer => ({ body: { auth: { phase: "waiting", flowId, authorizationUrl: link(flowId), expiresAt: null } } });
  const field = () => document.querySelector("input");
  const open = async () => { await show(createElement(ManagedEngineSetup, { instance: engine as never, signInOnly: true })); await press("Sign in with Google"); };

  it("offers Open in browser and Copy link instead of opening the default browser itself", async () => {
    answers = [started("one")];
    await open();
    expect(openExternal).not.toHaveBeenCalled();
    await press("Copy link");
    expect(await navigator.clipboard.readText()).toBe(link("one"));
    expect(words()).toContain("Copied");
    expect(openExternal).not.toHaveBeenCalled();
    await press("Open in browser");
    expect(openExternal.mock.calls).toEqual([[link("one")]]);
    expect(asked).toHaveLength(1);
  });

  it("drops a sign-in the server ended, so one press starts a new one and the old code is not sent again", async () => {
    answers = [started("one"), { body: { error: "Google didn't accept that code." }, status: 500 }, started("two")];
    await open();
    await type(field()!, "4/0A-old");
    await send();
    expect(field()).toBeNull();
    expect(lines()).toContain("Google didn't accept that code.");
    await press("Sign in with Google");
    expect(field()!.value).toBe("");
    await press("Open in browser");
    expect(openExternal.mock.calls).toEqual([[link("two")]]);
  });

  it("keeps the sign-in open after a paste turned away before use (400)", async () => {
    answers = [started("one"), { body: { error: "That code is from an earlier Google page." }, status: 400 }];
    await open();
    await type(field()!, "https://antigravity.google/oauth-callback?code=x&state=old");
    await send();
    expect(field()).not.toBeNull();
    await press("Open in browser");
    expect(openExternal.mock.calls).toEqual([[link("one")]]);
  });

  it("opening Google in the browser keeps what was typed; cancelling and starting a new sign-in clears it", async () => {
    answers = [started("one"), { body: { ok: true } }, started("two")];
    await open();
    await type(field()!, "4/0A-half");
    await press("Open in browser");
    expect(field()!.value).toBe("4/0A-half");
    await press("Cancel");
    expect(asked.at(-1)).toEqual({ to: "POST /api/instances/antigravity/auth/cancel", body: { flowId: "one" } });
    expect(field()).toBeNull();
    await press("Sign in with Google");
    expect(field()!.value).toBe("");
  });

  it("says so when the browser did not open, and keeps the link to copy", async () => {
    answers = [started("one")];
    await open();
    openExternal.mockRejectedValueOnce(new Error("no handler for https"));
    await press("Open in browser");
    expect(lines()).toContain("Couldn't open your browser. Copy the link and open it there.");
    expect(words()).toContain("Copy link");
  });
});

it("adds a named account, then hands its id back so its sign-in can start", async () => {
  const accounts = [{ instanceId: "chatgpt-second", displayName: "Work" }];
  const onAdded = vi.fn();
  answers = [{ body: { instanceId: "chatgpt-second", instances: accounts } }];
  await show(createElement(AddAccount, { label: "Add another", endpoint: "/api/instances/antigravity-accounts", onAdded, extra: { sourceInstanceId: "google-original" } }));
  await act(async () => { buttons()[0]!.click(); });
  await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, " Work ");
  await send();
  expect(asked).toEqual([{ to: "POST /api/instances/antigravity-accounts", body: { displayName: "Work", sourceInstanceId: "google-original" } }]);
  expect(dispatched).toEqual([{ type: "instances", instances: accounts }]);
  expect(onAdded).toHaveBeenCalledWith("chatgpt-second", "Work");
  expect(openExternal).not.toHaveBeenCalled();
});
