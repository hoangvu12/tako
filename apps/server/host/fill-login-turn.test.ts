import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { Surface } from "../../../packages/shared/wire.ts";
import type { LoginToFill } from "../browser/open-browser/device-login.ts";
import type { BotRecord } from "../store.ts";
import { FakeLoginPage, LOGIN_FORM } from "../testing/fake-login-page.ts";
import { parseTotpKey, totpCode, type TotpKey } from "../totp.ts";
import { createFillLoginTurn, DESKTOP_TAKEN, type FillLoginTurnDeps } from "./fill-login-turn.ts";

const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const bot = { id: "b1", name: "Statements", browser: true, browserProfile: "bank" } as unknown as BotRecord;
const BANK = { site: "bank.test", hosts: ["bank.test"], exactHost: false, username: "person@example.test" };

function harness(over: Partial<FillLoginTurnDeps> & { at?: Surface | null } = {}) {
  const moveToBrowser = vi.fn(over.moveToBrowser ?? (() => true));
  const target = vi.fn(over.target ?? (async () => null));
  const deps: FillLoginTurnDeps = {
    place: () => (over.at === undefined ? "vm" : over.at),
    current: (b) => b,
    builtInBrowserOn: () => true,
    browserSelectable: () => true,
    claim: () => true,
    withSecretInput: (_session, _spec, fill) => fill(),
    logins: { sitesFor: async () => [BANK], candidates: async () => [], markUsed: async () => {} },
    onePasswordTrouble: async () => undefined,
    loginInput: () => ({ engine: async () => null, insertText: async () => {}, press: async () => {}, click: async () => {}, reloadIfBotsScriptRan: async () => false }),
    remember: () => {},
    stepContext: () => ({ botId: "b1", botName: "Statements", threadId: "t1", generation: "g1", turnId: () => null, record: false }),
    desktop: async () => null,
    theirComputer: async () => ({ refusal: "This turn has no computer, so nothing ran." }),
    requireActive: () => {},
    ...over,
    moveToBrowser,
    target,
  };
  const { fillLoginForTurn } = createFillLoginTurn(deps);
  const fill = (...args: [BotRecord, typeof turn, unknown, unknown]) => fillLoginForTurn(...args, new AbortController().signal);
  return { fill, moveToBrowser, target };
}

describe("fill_login outside the bot's own browser", () => {
  it.each(["vm", "cloud"] as const)("moves a request on %s to the bot's browser and tells the bot to end the turn", async (at) => {
    const { fill, moveToBrowser, target } = harness({ at });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(moveToBrowser).toHaveBeenCalledWith(turn);
    expect(target).not.toHaveBeenCalled();
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain("never types one on the screen of");
    expect(answer.text).toContain("moving this conversation to your own browser");
    expect(answer.text).toContain("End this turn now");
    expect(answer.text).not.toContain("request_sign_in");
  });

  it("asks for a sign-in on the screen when this run cannot move, without moving it", async () => {
    const { fill, moveToBrowser } = harness({ moveToBrowser: () => false });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(moveToBrowser).toHaveBeenCalledOnce();
    expect(answer.text).toContain("this run cannot move to your browser");
    expect(answer.text).toContain("Call request_sign_in so the person signs in on the Local VM.");
  });

  it("never moves when the bot has no login to fill, and says 1Password could not be read", async () => {
    const { fill, moveToBrowser } = harness({
      logins: { sitesFor: async () => [], candidates: async () => [], markUsed: async () => {} },
      onePasswordTrouble: async () => "Could not reach 1Password. Check the internet connection and try again.",
    });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(moveToBrowser).not.toHaveBeenCalled();
    expect(answer.text).toBe("You have no saved logins to fill (1Password could not be read just now: Could not reach 1Password. Check the internet connection and try again.). Call request_credential with credential_id \"login\" and the site: the person types the username and password on a secure card (saved to their Vault unless they untick it), you never see them, and you are resumed to call fill_login. Use request_sign_in instead only for a step no login can fill (a CAPTCHA, a passkey, an approval on their phone, an OAuth consent) or when they would rather sign in themselves. They can also sign in themselves on the Local VM with request_sign_in.");
  });

  it("never moves when the bot's browser cannot be its place, and says why", async () => {
    const off = harness({ browserSelectable: () => false, builtInBrowserOn: () => false });
    const answer = await off.fill(bot, turn, undefined, undefined);
    expect(off.moveToBrowser).not.toHaveBeenCalled();
    expect(answer.text).toContain("the built-in browser is off for you here");
    const missing = harness({ browserSelectable: () => false });
    expect((await missing.fill(bot, turn, undefined, undefined)).text).toContain("it is not installed yet, or this AI model cannot use browser tools");
    expect(missing.moveToBrowser).not.toHaveBeenCalled();
  });

  it("keeps the plain answer for a conversation with no place at all", async () => {
    const { fill } = harness({ at: null, browserSelectable: () => false });
    expect(await fill(bot, turn, undefined, undefined)).toEqual({ ok: false, text: "fill_login works in the built-in browser, and this conversation has none. Call request_sign_in instead." });
  });
});

describe("fill_login on the person's own computer", () => {
  const PASSWORD = "fake-Desk!pass";
  const login = { ...BANK, id: "l1", source: "card" as const };
  const says = (text: string, more: object = {}) => ({ content: [{ type: "text" as const, text }], isError: false, ...more });

  function onTheirs(address: string, filled: object = {}, totp: TotpKey | null = null) {
    const calls: Array<{ tool: string; args: object }> = [];
    const read = vi.fn(async () => ({ password: PASSWORD, totp }));
    const markUsed = vi.fn(async () => {});
    const h = harness({
      at: "local",
      logins: { sitesFor: async () => [BANK], candidates: async (_bot, host) => (host === "bank.test" ? [{ ...login, secrets: read }] : []), markUsed },
      theirComputer: async () => ({ call: async (tool, args) => { calls.push({ tool, args }); return tool === "agent_browser_get_url" ? says(address) : says("Filled it.", filled); } }),
    });
    return { ...h, calls, read, markUsed };
  }

  it("sends that computer the login saved for the page its tab shows, and tells the bot how it went", async () => {
    const { fill, calls, markUsed, moveToBrowser } = onTheirs("https://bank.test/sign-in", { structuredContent: { ok: true, text: "Signed in.", loginId: "l1" } });
    expect(await fill(bot, turn, undefined, undefined)).toEqual({ ok: true, text: "Signed in." });
    expect(calls.at(-1)!.args).toEqual({ login: { ...login, secrets: { password: PASSWORD, codes: null } }, submit: true });
    expect(markUsed).toHaveBeenCalledWith("l1");
    expect(moveToBrowser).not.toHaveBeenCalled();
  });

  it("sends the one-time codes of now and next, never the authenticator key", async () => {
    const key = parseTotpKey("JBSWY3DPEHPK3PXP")!;
    const { fill, calls } = onTheirs("https://bank.test/sign-in", { structuredContent: { ok: true, text: "Signed in." } }, key);
    const before = Date.now();
    await fill(bot, turn, undefined, undefined);
    const { codes } = (calls.at(-1)!.args as LoginToFill).login.secrets;
    const [now, next] = codes!;
    expect([totpCode(key, before), totpCode(key, before + 30_000)]).toContain(now!.code);
    expect(now!.leftMs).toBeLessThanOrEqual(30_000);
    expect(next!.leftMs - now!.leftMs).toBe(30_000);
    expect(JSON.stringify(calls)).not.toContain(key.secret);
  });

  it("reads and sends no login for a page of another site, and asks for one", async () => {
    const { fill, calls, read } = onTheirs("https://bank.test.evil.test/sign-in");
    expect(await fill(bot, turn, undefined, undefined)).toMatchObject({ ok: false, text: expect.stringMatching(/^No saved login for bank\.test\.evil\.test\..*call request_credential with credential_id "login"/u) });
    expect(read).not.toHaveBeenCalled();
    expect(calls.map(({ tool }) => tool)).toEqual(["agent_browser_get_url"]);
  });

  it("passes on in words that the person stopped it there", async () => {
    const { fill, markUsed } = onTheirs("https://bank.test/sign-in");
    expect(await fill(bot, turn, undefined, undefined)).toEqual({ ok: false, text: "Filled it." });
    expect(markUsed).not.toHaveBeenCalled();
  });
});

describe("fill_login in the bot's own browser", () => {
  it("fills there and never asks to move", async () => {
    const { fill, moveToBrowser, target } = harness({ at: "browser" });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(moveToBrowser).not.toHaveBeenCalled();
    expect(target).toHaveBeenCalledOnce();
    expect(answer).toEqual({ ok: false, text: "The browser is not available on this computer right now. Call request_sign_in instead." });
  });

  it("says 1Password could not be read when no login matches the page", async () => {
    const { fill } = harness({
      at: "browser",
      target: async () => ({ session: "bot-b1", spec: { command: "agent-browser", env: {} }, env: {} }),
      loginInput: () => ({ engine: async () => ({ url: "https://bank.test/sign-in" }), insertText: async () => {}, press: async () => {}, click: async () => {}, reloadIfBotsScriptRan: async () => false }),
      onePasswordTrouble: async () => "1Password is limiting requests right now. Try again in a few minutes.",
    });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain("No saved login for bank.test.");
    expect(answer.text).toContain("1Password could not be read just now, so its logins may be missing: 1Password is limiting requests right now.");
  });
});

describe("fill_login on the bot's own VPS desktop", () => {
  const PASSWORD = "fake-Vps!pass";
  let page: FakeLoginPage | null = null;
  afterEach(() => { page?.close(); page = null; });

  function onDesktop(over: Partial<FillLoginTurnDeps> = {}) {
    page = new FakeLoginPage("https://bank.test/sign-in", LOGIN_FORM);
    page.answer = () => ({ navigate: { url: "https://bank.test/home", html: "<title>Home</title><h1>Signed in</h1>" } });
    const current = page;
    const finish = vi.fn();
    const markUsed = vi.fn(async () => {});
    const desktop = vi.fn(async () => ({
      input: { engine: (args: string[]) => current.engine(args), insertText: (text: string) => current.insertText(text), press: (key: string) => current.press(key), click: (selector: string) => current.click(selector), reloadIfBotsScriptRan: async () => false },
      finish,
    }));
    const h = harness({
      at: "cloud",
      logins: { sitesFor: async () => [BANK], candidates: async (_bot, host) => host === "bank.test" ? [{ ...BANK, id: "l1", source: "card", secrets: async () => ({ password: PASSWORD, totp: null }) }] : [], markUsed },
      desktop,
      ...over,
    });
    return { ...h, page: current, finish, markUsed, desktop };
  }

  it("fills and submits in the desktop's Chromium, never moving the conversation or telling anyone to choose Browser", async () => {
    const { fill, moveToBrowser, target, page: shown, finish, markUsed } = onDesktop();
    const answer = await fill(bot, turn, undefined, undefined);
    expect(answer.ok).toBe(true);
    expect(answer.text).toContain("Filled the username and the password for person@example.test on bank.test and submitted it");
    expect(answer.text).not.toMatch(/Browser|moving this conversation/u);
    expect(moveToBrowser).not.toHaveBeenCalled();
    expect(target).not.toHaveBeenCalled();
    expect(shown.typed).toEqual(["person@example.test", PASSWORD]);
    expect(markUsed).toHaveBeenCalledWith("l1");
    expect(finish).toHaveBeenCalledOnce();
    // the password went in as typing only: never in a page script or the bot's answer
    expect(JSON.stringify(shown.engineCalls)).not.toContain(PASSWORD);
    expect(JSON.stringify(answer)).not.toContain(PASSWORD);
  });

  it("asks for a login on the sealed card when the bot has none, without opening the desktop", async () => {
    const { fill, desktop } = onDesktop({ logins: { sitesFor: async () => [], candidates: async () => [], markUsed: async () => {} } });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(desktop).not.toHaveBeenCalled();
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain('Call request_credential with credential_id "login" and the site');
  });

  it("passes on the desktop's refusal, such as the person holding the computer", async () => {
    const { fill } = onDesktop({ desktop: async () => ({ refusal: "The person is using your computer right now. Wait for them to hand it back, then call fill_login again." }) });
    expect(await fill(bot, turn, undefined, undefined)).toEqual({ ok: false, text: "The person is using your computer right now. Wait for them to hand it back, then call fill_login again." });
  });

  it("stops, clears the page and lets the computer go when the person takes control mid-fill", async () => {
    const { page: shown, finish } = onDesktop();
    let typed = 0;
    const desktop = async () => ({
      input: { engine: (args: string[]) => shown.engine(args), insertText: async (text: string) => { if (++typed > 1) throw new Error(DESKTOP_TAKEN); await shown.insertText(text); }, press: (key: string) => shown.press(key), click: (selector: string) => shown.click(selector), reloadIfBotsScriptRan: async () => false },
      finish,
    });
    const taken = harness({ at: "cloud", logins: { sitesFor: async () => [BANK], candidates: async () => [{ ...BANK, id: "l1", source: "card", secrets: async () => ({ password: PASSWORD, totp: null }) }], markUsed: async () => {} }, desktop });
    const answer = await taken.fill(bot, turn, undefined, undefined);
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain("The person took control of your computer");
    expect(finish).toHaveBeenCalledOnce();
    expect(shown.typed).toEqual(["person@example.test"]);
  });

  it("falls back to the screen answer when the desktop has no Chromium the server reaches", async () => {
    const { fill } = onDesktop({ desktop: async () => null, browserSelectable: () => false });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain("Call request_sign_in so the person signs in on");
    expect(answer.text).not.toContain("choose Browser");
  });
});

describe("fill_login with a login the site refuses", () => {
  const browser = async () => ({ session: "bot-b1", spec: { command: "agent-browser", env: {} }, env: {} });
  const refused = (alert: string) => async () => ({ ok: false, text: "The site did not accept the login.", loginId: "l1", rejected: { step: "login" as const, alert } });

  it("removes a login the site calls wrong, and the bot hears the person was told", async () => {
    const rejected = vi.fn(async () => ({ site: "bank.test", host: "bank.test", change: "removed" as const }));
    const loginRejected = vi.fn(() => " Removed and the person was told.");
    const { fill } = harness({ at: "browser", target: browser, withSecretInput: refused("Incorrect password."),
      logins: { sitesFor: async () => [BANK], candidates: async () => [], markUsed: async () => {}, rejected }, loginRejected });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(rejected).toHaveBeenCalledWith("l1", "login", "invalid");
    expect(loginRejected).toHaveBeenCalledWith("b1", "t1", { site: "bank.test", host: "bank.test", change: "removed" });
    expect(answer).toEqual({ ok: false, text: "The site did not accept the login. Removed and the person was told." });
  });

  it("passes on a temporary refusal as temporary, so nothing is removed", async () => {
    const rejected = vi.fn(async () => null);
    const { fill } = harness({ at: "browser", target: browser, withSecretInput: refused("Too many attempts. Try again later."),
      logins: { sitesFor: async () => [BANK], candidates: async () => [], markUsed: async () => {}, rejected }, loginRejected: () => null });
    const answer = await fill(bot, turn, undefined, undefined);
    expect(rejected).toHaveBeenCalledWith("l1", "login", "transient");
    expect(answer.text).toBe("The site did not accept the login.");
  });
});
