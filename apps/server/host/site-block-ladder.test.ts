import { describe, expect, it } from "vite-plus/test";
import type { HumanCheckPage } from "./human-check-watch.ts";
import { LADDER_RELOAD_AT_MS, LADDER_WAIT_MS, otherRoutesHint, runSiteBlockLadder, wallState } from "./site-block-ladder.ts";

const page = (over: Partial<HumanCheckPage> = {}): HumanCheckPage => ({
  title: "Pastebin", text: "New paste", textLength: 2_400, nodes: 300, controls: 40, busy: false, scripts: [], iframes: [], selectors: [], status: 200, ...over,
});
/** Cloudflare's "Performing security verification" interstitial, Turnstile running inside it. */
const verifying = page({ title: "Just a moment...", text: "pastebin.com\nPerforming security verification\nVerifying...", textLength: 90, controls: 0, status: 403,
  selectors: ["#challenge-running"], iframes: ["https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0"] });
const denied = page({ title: "Access denied", text: "Access denied. Your request was blocked.", textLength: 60, controls: 0, status: 403 });
const captcha = page({ title: "Are you a robot?", text: "Please verify you are human", textLength: 40, iframes: ["https://www.google.com/recaptcha/api2/anchor?k=1"] });

function site(pages: Array<HumanCheckPage | null>, { afterReload = null as Array<HumanCheckPage | null> | null } = {}) {
  let t = 0;
  let queue = [...pages];
  const log: string[] = [];
  return {
    log,
    deps: {
      read: async () => { const next = queue.length > 1 ? queue.shift()! : queue[0]!; log.push(next ? wallState(next) : "between"); return next; },
      reload: async () => { log.push(`reload@${t}`); if (afterReload) { queue = [...afterReload]; afterReload = null; } },
      sleep: async (ms: number) => { t += ms; },
      now: () => t,
    },
  };
}

describe("the general bot-wall states", () => {
  it.each<[string, HumanCheckPage, string]>([
    ["an ordinary page", page(), "clear"],
    ["Cloudflare's \"Verifying...\" interstitial", verifying, "checking"],
    ["a 403 access denied", denied, "blocked"],
    ["a robot page with a reCAPTCHA", captcha, "check"],
    ["a 429", page({ title: "429 Too Many Requests", text: "Too Many Requests", textLength: 20, status: 429 }), "blocked"],
    ["PerimeterX's press and hold", page({ title: "Access to this page has been denied", text: "Press & Hold to confirm you are a human (and not a bot).", textLength: 70, selectors: ["#px-captcha"] }), "check"],
  ])("%s is %s", (_name, probe, state) => {
    expect(wallState(probe)).toBe(state);
  });
});

describe("Tako's own recovery from a bot wall", () => {
  it("waits out a self-clearing interstitial quietly, without reloading", async () => {
    const fixture = site([verifying, verifying, verifying, null, page()]);
    expect(await runSiteBlockLadder(fixture.deps)).toEqual({ outcome: "cleared", waitedMs: 12_500 });
    expect(fixture.log.some((line) => line.startsWith("reload"))).toBe(false);
  });

  it("reloads an interstitial once, partway through a wait of about 45 s", async () => {
    const fixture = site([verifying], { afterReload: [null, page()] });
    const result = await runSiteBlockLadder(fixture.deps);
    expect(fixture.log.filter((line) => line.startsWith("reload"))).toEqual([`reload@${LADDER_RELOAD_AT_MS}`]);
    expect(result).toMatchObject({ outcome: "cleared" });
  });

  it("gives an interstitial that never clears the whole wait and one reload, then goes on", async () => {
    const fixture = site([verifying]);
    const result = await runSiteBlockLadder(fixture.deps);
    expect(result).toEqual({ outcome: "check", waitedMs: LADDER_WAIT_MS });
    expect(fixture.log.filter((line) => line.startsWith("reload"))).toHaveLength(1);
  });

  it("does not wait 45 s on a hard block: one reload and a short look", async () => {
    const fixture = site([denied]);
    expect(await runSiteBlockLadder(fixture.deps)).toEqual({ outcome: "blocked", waitedMs: 10_000 });
    expect(fixture.log.filter((line) => line.startsWith("reload"))).toEqual(["reload@2500"]);
  });

  it("leaves a captcha to a person after the same short look", async () => {
    const fixture = site([captcha]);
    const result = await runSiteBlockLadder(fixture.deps);
    expect(result).toEqual({ outcome: "check", waitedMs: expect.any(Number) });
    expect(result.outcome === "check" && result.waitedMs).toBeLessThan(15_000);
  });

  it("reports a page with nothing on it, a page it cannot read, and only looks once on a repeat", async () => {
    expect(await runSiteBlockLadder(site([page()]).deps)).toEqual({ outcome: "none" });
    expect(await runSiteBlockLadder(site([null]).deps)).toEqual({ outcome: "unreadable" });
    const repeat = site([verifying]);
    expect(await runSiteBlockLadder(repeat.deps, { quick: true })).toEqual({ outcome: "check", waitedMs: 0 });
    expect(repeat.log).toEqual(["checking"]);
    expect(await runSiteBlockLadder(site([page()]).deps, { quick: true })).toMatchObject({ outcome: "cleared" });
  });
});

describe("other routes to the same goal", () => {
  it("names a known site's API and the general routes, and the general routes alone for any other site", () => {
    expect(otherRoutesHint("pastebin.com")).toMatch(/^For pastebin\.com: Pastebin has an API .*api_post\.php.*request_credential.*GitHub gist.*dpaste\.org/);
    expect(otherRoutesHint("www.pastebin.com")).toMatch(/Pastebin has an API/);
    const general = otherRoutesHint("tickets.example");
    expect(general).toMatch(/^In general: the site's official API .*connected app .*another site /);
    expect(general).not.toMatch(/For tickets\.example/);
  });
});
