import { describe, expect, it } from "vite-plus/test";

import { hasOwnBrowser } from "../../packages/shared/computers.ts";
import {
  browserIsThePlace,
  chosenPin,
  cloudPlaceRefusal,
  computerSkippedNote,
  computerToolsRefusal,
  destinationOf,
  followedPin,
  isHandedWork,
  mountsBrowser,
  parseSurface,
  pickPrompt,
  pinSource,
  placeUnavailable,
  resolveSurface as resolvePlaceOfTurn,
  surfaceOfComputerKind,
  surfacePrompt,
} from "./surface.ts";

const DEVICE = "0b6f2c1e-6d8a-4c47-9a53-1f0e5c7d2b90", CONNECTED = "0123456789ab";
const resolveSurface = (input: Omit<Parameters<typeof resolvePlaceOfTurn>[0], "botId">) => resolvePlaceOfTurn({ botId: "miso", ...input });
const OFF = { destination: "off", browserOn: hasOwnBrowser({ computer: "off" }) } as const;

describe("browserIsThePlace", () => {
  it("is true only where the conversation works on the built-in browser", () => {
    expect(browserIsThePlace(resolveSurface({ destination: "browser", browserOn: true }))).toBe(true);
    expect(browserIsThePlace(resolveSurface({ destination: undefined, pinnedSurface: "browser", browserOn: true }))).toBe(true);
    expect(browserIsThePlace(resolveSurface({ destination: undefined, browserOn: true }))).toBe(false);
    expect(browserIsThePlace(resolveSurface({ destination: "browser", browserOn: false }))).toBe(false);
    expect(browserIsThePlace(resolveSurface({ destination: "local", browserOn: true }))).toBe(false);
    expect(browserIsThePlace(resolveSurface(OFF))).toBe(false);
  });
});

describe("isHandedWork", () => {
  it("counts only work another bot handed over: not a person's own resumed root, not a consult", () => {
    expect(isHandedWork({ parentId: "root-1", mode: "work" })).toBe(true);
    expect(isHandedWork({ mode: "work" })).toBe(false);
    expect(isHandedWork({ parentId: "root-1", mode: "consult" })).toBe(false);
    expect(isHandedWork(undefined)).toBe(false);
  });
});

describe("pinSource", () => {
  it("counts a turn's own pin to the place Works on names as Works on, so This computer is not asked for again", () => {
    expect(pinSource("local", { surfaceSource: "auto" }, "local")).toBe("works-on");
    expect(pinSource("local", { surfaceSource: "auto" }, undefined)).toBe("auto-pin");
    expect(pinSource("local", { surfaceSource: "auto" }, "vm")).toBe("auto-pin");
    expect(pinSource("local", { surfaceSource: "user" }, "local")).toBe("pin");
    expect(pinSource("local", {}, undefined)).toBe("pin");
    expect(pinSource("local", undefined, "cloud")).toBe("pin");
  });
});

describe("followedPin", () => {
  const browserAuto = { surface: "browser" as const, surfaceSource: "auto" as const };

  it("drops a browser pin Auto recorded while the bot has its own cloud computer, so the turn mounts that computer", () => {
    expect(followedPin(browserAuto, undefined, true)).toBeUndefined();
    expect(resolveSurface({ destination: undefined, pinnedSurface: followedPin(browserAuto, undefined, true), browserOn: true }).computer).toBeUndefined();
    expect(browserIsThePlace(resolveSurface({ destination: undefined, pinnedSurface: followedPin(browserAuto, undefined, true), browserOn: true }))).toBe(false);
  });

  it("keeps every other pin as it is", () => {
    expect(followedPin(browserAuto, undefined, false)).toBe("browser");
    expect(followedPin({ surface: "browser", surfaceSource: "user" }, undefined, true)).toBe("browser");
    expect(followedPin(browserAuto, "browser", true)).toBe("browser");
    expect(followedPin({ surface: "cloud", surfaceSource: "auto" }, undefined, true)).toBe("cloud");
    expect(followedPin({ surface: "vm", surfaceSource: "auto" }, undefined, true)).toBe("vm");
    expect(followedPin(undefined, undefined, true)).toBeUndefined();
  });
});

describe("chosenPin", () => {
  // The browser's tools are loaded up front where the browser is the chosen place: decided on that alone, the turn that
  // pinned the browser on its own hands the next turn the browser exactly as it was handed itself.
  const preloads = (destination: "browser" | undefined, task?: { surface?: "browser" | "local"; surfaceSource?: "user" | "auto" }) =>
    browserIsThePlace(resolveSurface({ destination, pinnedSurface: chosenPin(task), browserOn: true }));

  it("leaves out a pin a turn made on its own, and keeps the person's", () => {
    expect(chosenPin(undefined)).toBeUndefined();
    expect(chosenPin({ surface: "browser", surfaceSource: "auto" })).toBeNull();
    expect(chosenPin({ surface: "browser", surfaceSource: "user" })).toBe("browser");
    expect(chosenPin({ surface: "local" })).toBe("local");
  });

  it("hands an Auto conversation's browser the same way before and after a turn pinned it", () => {
    expect(preloads(undefined)).toBe(false);
    expect(preloads(undefined, { surface: "browser", surfaceSource: "auto" })).toBe(false);
    expect(preloads("browser")).toBe(true);
    expect(preloads("browser", { surface: "browser", surfaceSource: "auto" })).toBe(true);
    expect(preloads(undefined, { surface: "browser", surfaceSource: "user" })).toBe(true);
  });
});

describe("resolveSurface", () => {
  it("browser destination mounts only the built-in browser", () => {
    expect(resolveSurface({ destination: "browser", browserOn: true })).toEqual({
      computer: "off",
      browser: true,
      pinned: null,
      note: "",
    });
  });

  it("browser destination with the browser switched off mounts nothing and says so", () => {
    const plan = resolveSurface({ destination: "browser", browserOn: false });
    expect(plan.computer).toBe("off");
    expect(plan.browser).toBe(false);
    expect(plan.note).toMatch(/switched off in App Settings/);
    expect(plan.note).toMatch(/no browser and no computer/);
  });

  it("a computer destination mounts only that computer: one place per turn", () => {
    for (const destination of ["cloud", "vm", "local"] as const) {
      expect(resolveSurface({ destination, browserOn: true })).toEqual({ computer: destination, browser: false, pinned: null, note: "" });
      expect(resolveSurface({ destination, browserOn: false })).toMatchObject({ computer: destination, browser: false });
    }
  });

  it("a thread a bot opened mounts the built-in browser beside any computer, since no person watches it", () => {
    for (const destination of ["cloud", "vm", "local"] as const) {
      expect(resolveSurface({ destination, browserOn: true, botOpened: true })).toEqual({ computer: destination, browser: true, pinned: null, note: "", botOpened: true });
      expect(resolveSurface({ destination, browserOn: false, botOpened: true })).toMatchObject({ computer: destination, browser: false });
    }
    expect(resolveSurface({ destination: undefined, pinnedSurface: "vm", browserOn: true, botOpened: true })).toMatchObject({ computer: "vm", browser: true, pinned: "vm" });
    expect(resolveSurface({ destination: undefined, browserOn: true, botOpened: true })).toMatchObject({ computer: undefined, browser: true, botOpened: true });
    expect(resolveSurface({ ...OFF, botOpened: true })).toMatchObject({ computer: "off", browser: false });
  });

  it("a chat on a computer has that computer's browser even where this server offers none of its own", () => {
    for (const destination of ["cloud", "vm", "local", undefined] as const) {
      const plan = resolveSurface({ destination, browserOn: false });
      expect(mountsBrowser(plan, destination ?? "cloud")).toBe(true);
      expect(mountsBrowser(plan, null)).toBe(false);
    }
  });

  it("a chat on no computer has this server's own browser where it offers one", () => {
    expect(mountsBrowser(resolveSurface({ destination: undefined, browserOn: true }), null)).toBe(true);
    expect(mountsBrowser(resolveSurface({ destination: "browser", browserOn: true }), null)).toBe(true);
  });

  it("Off mounts no computer and no browser, and has the bot ask for one instead of sending the person to a page", () => {
    const plan = resolveSurface(OFF);
    expect(plan).toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(plan.note).toContain('Your "Use computer" setting is Off, so no computer or built-in browser is mounted this turn.');
    expect(plan.note).toContain('call tako_action with action bot.set-computer and input {"id":"miso","computer":null}');
    expect(plan.note).toContain("After a no, finish what needs no screen");
    expect(surfacePrompt({ computer: null, browser: false }, { note: plan.note })).toBe(plan.note);
  });

  it("Off on an engine with its own shell keeps that shell and says so", () => {
    const plan = resolveSurface({ ...OFF, engineShell: true });
    expect(plan).toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(plan.note).toContain("Your own shell and files in your working folder still work");
    expect(resolveSurface(OFF).note).not.toContain("Your own shell");
  });

  it("a Problems to look at turn that lost its computer is told why and that it has none", () => {
    const note = computerSkippedNote("The team's cloud computer is missing; explicitly create or retry it from the Team map.");
    expect(note).toMatch(/^ This turn answers a Team incidents report and your computer could not be prepared for it \(The team's cloud computer is missing; explicitly create or retry it from the Team map\), so no computer is mounted/);
    expect(note).toMatch(/never claim to have checked that computer yourself\.$/);
    expect(surfacePrompt({ computer: null, browser: false }, { note })).toBe(note);
    const withBrowser = surfacePrompt({ computer: null, browser: true }, { note });
    expect(withBrowser).toMatch(/^ Everything you do on screen happens in the built-in browser tab/);
    expect(withBrowser.endsWith(note)).toBe(true);
  });

  it("Off is the one setting a conversation pin cannot override", () => {
    expect(resolveSurface({ ...OFF, pinnedSurface: "browser" }))
      .toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(resolveSurface({ ...OFF, pinnedSurface: "cloud" }))
      .toMatchObject({ computer: "off", browser: false, pinned: null });
  });

  it("a conversation pin wins over the bot's default, whatever that default is", () => {
    expect(resolveSurface({ destination: "cloud", pinnedSurface: "browser", browserOn: true }))
      .toEqual({ computer: "off", browser: true, pinned: "browser", note: "" });
    for (const destination of ["browser", undefined] as const) {
      for (const pin of ["cloud", "vm", "local"] as const) {
        expect(resolveSurface({ destination, pinnedSurface: pin, browserOn: true }))
          .toEqual({ computer: pin, browser: false, pinned: pin, note: "" });
      }
    }
  });

  it("keeps an unavailable browser pin instead of silently moving to another computer", () => {
    for (const destination of [undefined, "local", "vm", "cloud", "browser"] as const) {
      expect(resolveSurface({ destination, pinnedSurface: "browser", browserOn: false }))
        .toMatchObject({ computer: "off", browser: false, pinned: "browser",
          note: expect.stringMatching(/No computer is mounted instead/) });
    }
  });

  it("Auto without a pin leaves the computer to the dispatch and keeps the browser as its fallback", () => {
    expect(resolveSurface({ destination: undefined, browserOn: true })).toEqual({
      computer: undefined,
      browser: true,
      pinned: null,
      note: "",
    });
    expect(resolveSurface({ destination: undefined, browserOn: false })).toMatchObject({ computer: undefined, browser: false });
  });
});

describe("surfacePrompt", () => {
  it("names the computer, with web pages in that computer's own browser", () => {
    const text = surfacePrompt({ computer: "cloud", browser: true });
    expect(text).toContain("Everything you do on screen happens on the cloud computer: web pages through agent_browser_*, in its own Chromium, everything else through desktop_observe and desktop_act.");
    expect(text).toContain("If you need the user to sign in, tell them it is on the cloud computer.");
    expect(text).toContain("The person can watch you work in the Computer tab beside this chat.");
    expect(text).toMatch(/say in one short sentence where you are working/);
  });

  it("calls the person's device by its name, and works in a tab of the browser they have open there", () => {
    const text = surfacePrompt({ computer: "local", browser: true }, { deviceName: "Studio PC" });
    expect(text).toContain("Everything you do on screen happens on Studio PC: web pages through agent_browser_*, in a tab of your own in the browser the person has open there");
    expect(text).toContain("tell them it is on Studio PC");
    expect(text).not.toContain("this computer");
  });

  it("names only the computer when no separate browser is mounted", () => {
    const text = surfacePrompt({ computer: "vm", browser: false });
    expect(text).toContain("happens on the Local VM, web pages included, through its own browser.");
    expect(text).not.toContain("agent_browser_");
  });

  it("names only the browser tab when it is the only surface", () => {
    const text = surfacePrompt({ computer: null, browser: true });
    expect(text).toMatch(/happens in the built-in browser tab/);
    expect(text).toMatch(/no desktop computer this turn/);
    // The browser is only the screen: a coding engine's own shell and file tools still work.
    expect(text).not.toMatch(/file or shell computer/);
    expect(text).toContain("your own shell and file tools still work for ordinary code and file tasks");
    expect(text).toMatch(/Browser tab beside this chat/);
    expect(text).toMatch(/say in one short sentence where you are working/);
    expect(text).not.toMatch(/happens on the cloud computer/);
  });

  it("explains unavailable tools, and carries the note", () => {
    expect(surfacePrompt({ computer: null, browser: false })).toContain("No computer or built-in browser tools are mounted");
    expect(surfacePrompt({ computer: null, browser: false }, { note: " NOTE." })).toBe(" NOTE.");
  });

  it.each(["local", "vm", "cloud", "browser"] as const)("keeps screen work on the actual %s tools", (place) => {
    const text = surfacePrompt({ computer: place === "browser" ? null : place, browser: place === "browser" });
    expect(text).toContain("For screen and web work use these tools, not your engine's own desktop or browser tools");
    expect(text).toContain("Never act on one computer in place of another or call it by another's name.");
  });

  it("has a bot with nothing mounted pick its computer through chat instead of requiring menu nudges", () => {
    const text = surfacePrompt({ computer: null, browser: false }, { canSelect: true });
    expect(text).toContain("select_computer connects them");
    expect(text).not.toContain("ask the user to choose and connect a computer");
  });

  it("moves to another computer through select_computer, and through the person's settings where it can't pick", () => {
    const picks = surfacePrompt({ computer: "local", browser: false }, { deviceName: "Studio PC", canSelect: true });
    expect(picks).toContain("A request that names another computer does not move them: pick it with select_computer and go on there; only when the answer is pending, end this turn");
    expect(picks).not.toContain("ask the user to change where this conversation works");
    expect(surfacePrompt({ computer: "cloud", browser: false }))
      .toContain("does not move them: say so and ask the user to change where this conversation works in your settings, under Use computer");
  });

  it("tells a bot in a thread a bot opened to report back, not to wait for a person", () => {
    const mismatch = surfacePrompt({ computer: "vm", browser: false }, { botOpened: true });
    expect(mismatch).toContain("tell the bot that gave you this job which place you need and end your turn");
    expect(mismatch).not.toContain("ask the user to change where this conversation works");
    const none = surfacePrompt({ computer: null, browser: false }, { botOpened: true });
    expect(none).toContain("tell the bot that gave you this job which place you need and end your turn");
    expect(none).not.toContain("ask the user to choose where this conversation works");
    expect(surfacePrompt({ computer: "vm", browser: false }, { botOpened: true, canSelect: true }))
      .toBe(surfacePrompt({ computer: "vm", browser: false }, { canSelect: true }));
  });
});

describe("pickPrompt", () => {
  const computers = [{ name: "Studio", self: true }, { name: "Laptop", self: false }];

  it("names the computers to pick, and promises no screen or browser before that", () => {
    const text = pickPrompt(computers, { place: null, hasOwnCloud: false });
    expect(text).toContain('"Studio" (the one you run on), "Laptop"');
    expect(text).toContain("pick it with select_computer by name and go on in the same turn");
    expect(text).toContain("Until you pick one you have no screen and no browser");
    expect(text).not.toContain("brings you back");
  });

  it("says how to get back to the bot's own cloud computer once the chat works on another", () => {
    const text = pickPrompt(computers, { place: "local", hasOwnCloud: true });
    expect(text).toContain("surface cloud brings you back to your own cloud computer");
    expect(text).not.toContain("Until you pick one");
  });
});

describe("destinationOf", () => {
  it("reads the setting as Off, one computer's place, or nowhere yet", () => {
    expect(destinationOf("off")).toBe("off");
    expect(destinationOf(DEVICE)).toBe("local");
    expect(destinationOf(CONNECTED)).toBe("cloud");
    expect(destinationOf(undefined)).toBeUndefined();
    expect(destinationOf("nonsense")).toBeUndefined();
  });
});

describe("surface parsing", () => {
  it("accepts only the four surfaces off the wire", () => {
    expect(parseSurface("browser")).toBe("browser");
    expect(parseSurface("cloud")).toBe("cloud");
    expect(parseSurface("box")).toBeUndefined();
    expect(parseSurface(42)).toBeUndefined();
    expect(parseSurface(undefined)).toBeUndefined();
  });

  it("folds both cloud backends into one surface", () => {
    expect(surfaceOfComputerKind("box")).toBe("cloud");
    expect(surfaceOfComputerKind("vps")).toBe("cloud");
    expect(surfaceOfComputerKind("vm")).toBe("vm");
    expect(surfaceOfComputerKind("local")).toBe("local");
    expect(surfaceOfComputerKind(null)).toBeNull();
  });
});

it("says the browser is in a Browser tab only where that tab shows it, and never on a server or a cloud", () => {
  const desktop = surfacePrompt({ computer: null, browser: true }, { browserInComputerTab: true });
  expect(desktop).toContain("a Browser tab beside this chat");
  expect(desktop).toContain("The iPhone app has no view of your browser");
  const elsewhere = surfacePrompt({ computer: null, browser: true }, { browserInComputerTab: false });
  expect(elsewhere).not.toContain("Browser tab");
  expect(elsewhere).toContain("cannot watch this browser live");
  expect(elsewhere).toContain("call request_sign_in");
  expect(surfacePrompt({ computer: "cloud", browser: false }, { browserInComputerTab: true })).not.toContain("Browser tab");
});

it("does not instruct use of a selected browser when no surface is mounted", () => {
  expect(surfacePrompt({ computer: null, browser: false }, { canSelect: true })).not.toContain("For online research");
  expect(surfacePrompt({ computer: null, browser: true })).toContain("For online research");
});

it("splits reading the web from interactive work in the bot's browser, with its own tabs, pictures and sign-in card, only when it has one", () => {
  for (const [computer, tab, tabs] of [
    [null, "a Browser tab beside this chat", "keeps this conversation's pages in a tab of its own"],
    ["local", "the Computer tab beside this chat", "You see only your own tabs there, never the person's"],
  ] as const) {
    const text = surfacePrompt({ computer, browser: true });
    expect(text).toContain("Find and read information with web search and page fetches");
    expect(text).toContain("Use your browser for anything interactive");
    expect(text).toContain(tabs);
    expect(text).toContain("every agent_browser_screenshot you take is also posted in the chat");
    expect(text).toContain(tab);
    expect(text).toContain("call request_sign_in");
    expect(text).toContain("never make local files or drafts in place of work the person asked for on a website you can reach");
  }
  expect(surfacePrompt({ computer: "cloud", browser: false })).not.toContain("Use your browser for anything interactive");
  expect(surfacePrompt({ computer: null, browser: false })).not.toContain("Use your browser for anything interactive");
});

describe("cloudPlaceRefusal", () => {
  const engine = (patch: { computerMcp?: boolean }) => ({ name: "Llama", ...patch });

  it("lets every engine with computer tools use the cloud computer, whatever it runs on", () => {
    expect(cloudPlaceRefusal(engine({ computerMcp: true }), "works-on", "Scout")).toBeNull();
    expect(cloudPlaceRefusal(engine({ computerMcp: true }), "routine", "Scout")).toBeNull();
  });

  it("refuses an engine without computer tools as one state, its fix the same whatever the source", () => {
    const refused = cloudPlaceRefusal(engine({ computerMcp: false }), "works-on", "Scout")!;
    expect(refused).toMatchObject({ name: "PlaceUnavailableError", place: "cloud", row: { state: "cc-cannot", params: { bot: "Scout", model: "Llama" }, source: "works-on" } });
    expect(refused.message).toBe("Llama can't use a desktop. Choose a model that can, such as Claude or ChatGPT. Choose another model in Scout's settings.");
    for (const source of ["pin", "routine"] as const) {
      expect(cloudPlaceRefusal(engine({}), source, "Scout")?.message).toBe(refused.message);
    }
  });
});

describe("computerToolsRefusal", () => {
  it("refuses a Tool selection without the computer with one action: the setting that changes it", () => {
    const refused = computerToolsRefusal({ deny: ["mcp:computer:*"] }, "works-on", "Scout")!;
    expect(refused).toMatchObject({ name: "PlaceUnavailableError", place: "cloud", row: { state: "cc-tools-off", params: { bot: "Scout" }, source: "works-on" } });
    const line = "What Scout can use doesn't include a desktop. Change what Scout can use in its settings.";
    expect(refused.message).toBe(line);
    for (const source of ["pin", "routine"] as const) {
      expect(computerToolsRefusal({ allow: ["native:*"] }, source, "Scout")?.message).toBe(line);
    }
    expect(computerToolsRefusal({ allow: ["native:*"] }, "auto-pin", "Scout")?.message)
      .toBe("What Scout can use doesn't include a desktop. This conversation is back on auto. Change what Scout can use in its settings.");
  });

  it("lets every selection that keeps a computer tool through", () => {
    expect(computerToolsRefusal(undefined, "works-on", "Scout")).toBeNull();
    expect(computerToolsRefusal({ allow: ["native:*", "mcp:computer:screenshot"] }, "works-on", "Scout")).toBeNull();
    expect(computerToolsRefusal({ deny: ["mcp:computer:exec"] }, "works-on", "Scout")).toBeNull();
  });
});

describe("placeUnavailable", () => {
  it("words a passing cause's way on by where the place came from, and never says Set Works on to Auto", () => {
    const cause = (source: "works-on" | "pin" | "auto-pin" | "routine") =>
      placeUnavailable("cloud", { state: "cc-no-start", params: { bot: "Scout" }, source }).message;
    expect(cause("works-on")).toBe("Scout's cloud desktop didn't start. Try again.");
    expect(cause("pin")).toBe("Scout's cloud desktop didn't start. Start a new conversation to continue.");
    expect(cause("auto-pin")).toBe("Scout's cloud desktop didn't start. This conversation is back on auto. Send your message again.");
    expect(cause("routine")).toBe("Scout's cloud desktop didn't start. Change where this routine runs.");
    expect(placeUnavailable("vm", { state: "place-failed", params: { bot: "Scout", cause: "The private desktop isn't ready." }, source: "works-on" }))
      .toMatchObject({ name: "PlaceUnavailableError", place: "vm", message: "The private desktop isn't ready. Check it in its Computer tab." });
  });

  it("keeps the whole cause: no row cuts it", () => {
    const long = `${"x".repeat(400)}.`;
    expect(placeUnavailable("vm", { state: "place-failed", params: { bot: "Scout", cause: long }, source: "works-on" }).message)
      .toBe(`${long} Check it in its Computer tab.`);
  });
});
