// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Thinks, ThinksOffer, ThinksPick } from "../../../../../../../packages/shared/voice-presets";
import { letGoOfSlider, stepSliderTo } from "@/testing/slider";
import { setLocale, t } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type InstanceInfo } from "@/state/store";
import type { MixOnTheWire } from "./HearsRow";
import { savePart } from "./part-list";
import { ThinksRow } from "./ThinksRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const CLAUDE: InstanceInfo = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription",
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: "claude-haiku-5-5", options: [{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5" }, { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" }] },
  capabilities: { effortLevels: ["low", "medium", "high"] } as InstanceInfo["capabilities"],
};
const CODEX: InstanceInfo = {
  instanceId: "codex", driverKind: "codex", displayName: "Codex", access: "subscription",
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: "gpt-6-nova", options: [{ id: "gpt-6-nova", label: "GPT-6 Nova" }, { id: "gpt-6-luna", label: "GPT-6 Luna" }] },
};
const HAIKU: ThinksPick = { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5" };
const SONNET: ThinksPick = { ...HAIKU, model: "claude-sonnet-5-5" };
const MINE: MixOnTheWire = {
  id: "mine", name: "Mine", runs: "in-tako", needs: [], models: { hears: "Scribe", thinks: "Claude Haiku 5.5", speaks: "Flash" },
  parts: { hears: { from: "elevenlabs" }, thinks: { by: "tako" }, speaks: { from: "deepgram" } } as MixOnTheWire["parts"],
  thinksUnpicked: HAIKU,
};

const NINE_OF_ELEVENLABS = Array.from({ length: 9 }, (_, at) => ({ id: `its-own-${at}`, name: `Its own ${at}` }));
const SERVER_NAMES: Record<string, string> = { "claude-sonnet-5-5": "Sonnet, as the server names it", "claude-haiku-5-5": "Claude Haiku 5.5" };

let root: Root;
let saved: Thinks[];
let sentParts: string[][];
let refuses: string | null;
let configReads: boolean;
let offers: ThinksOffer[];
let theTryEnds: Promise<void> | null;
let codexIsSignedIn: boolean;
const found = () => [CLAUDE, codexIsSignedIn ? CODEX : { ...CODEX, snapshot: { ...CODEX.snapshot, authenticated: false } }];

async function answer(path: string, init?: RequestInit): Promise<Response> {
  if (path === "/api/voice/presets/mine" && init?.method === "PATCH" && !String(init.body).includes("speaks")) {
    await theTryEnds;
    if (refuses) return Response.json({ error: refuses }, { status: 409 });
    const { parts } = JSON.parse(String(init.body)) as { parts: { thinks: Thinks } };
    sentParts.push(Object.keys(parts));
    saved.push(parts.thinks);
    return Response.json({ ...MINE, thinksUnpicked: undefined, parts: { ...MINE.parts, thinks: saved.at(-1) }, models: { ...MINE.models, thinks: SERVER_NAMES[(saved.at(-1) as { pick: ThinksPick }).pick.model] } });
  }
  if (path === "/api/voice/presets/mine" && init?.method === "PATCH" && String(init.body).includes("speaks")) return Response.json({ ...MINE, thinksWas: { service: "elevenlabs", model: "glm-52", name: "GLM 5.2" } });
  if (path === "/api/voice/services/elevenlabs/models/answering") return Response.json({ models: NINE_OF_ELEVENLABS, recommended: "its-own-0", picked: null, inUse: "its-own-0" });
  if (path === "/api/voice/parts") return Response.json({ thinks: offers, hears: [], speaks: [] });
  if (path === "/api/config") return configReads ? Response.json({ voice: { models: {}, elevenLabsAgent: null } }) : Response.json({ error: "down" }, { status: 500 });
  if (path.startsWith("/api/instances")) return Response.json({ instances: found() });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });

function Page({ preset }: { preset: MixOnTheWire }) {
  const { state, dispatch } = useStore();
  useEffect(() => {
    dispatch({ type: "instances", instances: found() });
    dispatch({ type: "configStatus", config: { voice: { models: {}, elevenLabsAgent: null } } as ConfigStatus });
  }, [dispatch]);
  return state.config ? createElement(ThinksRow, { preset, picksItsAnsweringModel: null }) : null;
}

async function show(preset: MixOnTheWire): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Page, { preset }))));
  await settle();
}

const thinksButton = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Thinks: "]');
const pickerOpen = () => [...document.querySelectorAll('[role="dialog"][aria-label="Thinks"]')].at(-1)!;
const row = (label: string) => [...pickerOpen().querySelectorAll<HTMLButtonElement>("button[data-menu-row]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === label)!;
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };

const showAi = (name: string) => press(pickerOpen().querySelector(`[role="tab"][aria-label="${name}"]`)!);
async function slideThinkingTo(level: string): Promise<void> {
  const slider = pickerOpen()!.querySelector<HTMLInputElement>('input[type="range"]')!;
  const names = ["Default", "Low", "Medium", "High"];
  await act(async () => { stepSliderTo(slider, names.indexOf(level)); });
  await act(async () => { letGoOfSlider(slider); });
  await settle();
}

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  saved = [];
  sentParts = [];
  refuses = null;
  configReads = true;
  offers = [{ instanceId: "claude", engine: "claudeAgent", usesFunctions: {} }, { instanceId: "codex", engine: "codex", usesFunctions: {} }];
  theTryEnds = null;
  codexIsSignedIn = true;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("the Thinks row of a person's own preset", () => {
  it("builds a thinking level picked right after a model on that model, before the page has read the preset again", async () => {
    await show(MINE);
    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    expect(thinksButton()!.textContent).toBe("Sonnet, as the server names it");

    await press(thinksButton()!);
    await slideThinkingTo("High");
    expect(saved).toEqual([{ by: "tako", pick: SONNET }, { by: "tako", pick: { ...SONNET, effort: "high" } }]);
    expect(sentParts).toEqual([["thinks"], ["thinks"]]);
    expect(thinksButton()!.textContent).toBe("Sonnet, as the server names it · High");
  });

  it("says why at the row when the server refuses the pick, and shows what is still saved", async () => {
    refuses = "Calls can't use a preset that mixes services yet.";
    await show(MINE);
    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    expect(document.body.textContent).toContain("Calls can't use a preset that mixes services yet.");
    expect(thinksButton()!.textContent).toBe("Claude Haiku 5.5");
  });

  it("follows a later change of the other parts after the ticked model was picked again", async () => {
    const mine = { ...MINE, thinksUnpicked: undefined, parts: { ...MINE.parts, thinks: { by: "tako", pick: SONNET } }, models: { ...MINE.models, thinks: "Claude Sonnet 5.5" } } as MixOnTheWire;
    await show(mine);
    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    expect(saved).toEqual([{ by: "tako", pick: SONNET }]);
    await act(async () => root.render(createElement(StoreProvider, null, createElement(Page, { preset: { ...mine, needs: [{ kind: "engine", why: "no-functions" }] } as MixOnTheWire }))));
    await settle();
    expect(document.body.textContent).toContain(t("voice.presets.noFunctions"));
  });

  it("does not call a saved pick failed when only reading the settings again fails", async () => {
    configReads = false;
    await show(MINE);
    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    expect(saved).toEqual([{ by: "tako", pick: SONNET }]);
    expect(thinksButton()!.textContent).toBe("Sonnet, as the server names it");
    expect(document.body.textContent).not.toContain("down");
  });

  it("shows the model the server says will think while the person picked none, whichever AI comes first", async () => {
    await show({ ...MINE, models: { ...MINE.models, thinks: "GPT-6 Luna" }, thinksUnpicked: { instanceId: "codex", engine: "codex", model: "gpt-6-luna" } });
    expect(thinksButton()!.getAttribute("aria-label")).toBe("Thinks: GPT-6 Luna");
    await press(thinksButton()!);
    const ticked = [...pickerOpen().querySelectorAll<HTMLButtonElement>('button[data-menu-row][aria-pressed="true"]')].map((one) => one.getAttribute("aria-label") ?? one.textContent);
    expect(new Set(ticked)).toEqual(new Set(["GPT-6 Luna"]));
    expect(saved).toEqual([]);
  });

  const signInOffered = () => [...document.querySelectorAll("button")].some((one) => one.textContent === "Sign in");
  const sonnetPicked = { ...MINE.parts, thinks: { by: "tako", pick: SONNET } } as MixOnTheWire["parts"];

  it("says that no AI is signed in and leads to the sign-in", async () => {
    await show({ ...MINE, thinksUnpicked: undefined, models: { ...MINE.models, thinks: "Claude Sonnet 5.5" }, needs: [{ kind: "engine", why: "none-signed-in" }], parts: sonnetPicked });
    expect(document.body.textContent).toContain("No AI is signed in to think.");
    expect(signInOffered()).toBe(true);
    expect(thinksButton()!.getAttribute("aria-label")).toBe("Thinks: Claude Sonnet 5.5");
  });

  it("names the AI that can't think now while another is signed in, and leads to the sign-in", async () => {
    await show({ ...MINE, thinksUnpicked: undefined, models: { ...MINE.models, thinks: "Claude Sonnet 5.5" }, needs: [{ kind: "engine", why: "ai-not-ready" }], parts: sonnetPicked });
    expect(document.body.textContent).toContain("Claude can't think right now. Sign in or pick another model.");
    expect(signInOffered()).toBe(true);
  });

  it("names the model its AI no longer has, without a sign-in", async () => {
    await show({ ...MINE, thinksUnpicked: undefined, models: { ...MINE.models, thinks: "Claude Opus 3" }, needs: [{ kind: "engine", why: "model-gone" }],
      parts: { ...MINE.parts, thinks: { by: "tako", pick: { ...HAIKU, model: "claude-opus-3" } } } as MixOnTheWire["parts"] });
    expect(document.body.textContent).toContain("Claude no longer has Claude Opus 3. Pick another model.");
    expect(signInOffered()).toBe(false);
  });

  it("says that the model can't be used on calls, without a sign-in", async () => {
    await show({ ...MINE, needs: [{ kind: "engine", why: "no-functions" }] });
    expect(document.body.textContent).toContain("This model can't be used on calls");
    expect(signInOffered()).toBe(false);
  });

  it("asks for a model when none is picked and the usual one can't answer", async () => {
    await show({ ...MINE, thinksUnpicked: undefined, models: { hears: "Scribe", speaks: "Flash" }, needs: [{ kind: "engine", why: "nothing-picked" }] });
    expect(document.body.textContent).toContain("Pick a model to think with.");
    expect(signInOffered()).toBe(false);
  });

  it("offers a service's own models only when the server says they fit this preset", async () => {
    await show({ ...MINE, parts: { ...MINE.parts, speaks: { from: "elevenlabs" } } as MixOnTheWire["parts"] });
    await press(thinksButton()!);
    expect(pickerOpen().textContent).not.toContain("From ElevenLabs");
  });

  it("ticks the saved pick and its level under this computer's account, and saves a change on the saved account", async () => {
    const elsewhere: ThinksPick = { ...HAIKU, instanceId: "claude-on-another-computer", effort: "high" };
    await show({ ...MINE, thinksUnpicked: undefined, thinksPickHere: { ...HAIKU, effort: "high" }, parts: { ...MINE.parts, thinks: { by: "tako", pick: elsewhere } } as MixOnTheWire["parts"] });
    expect(thinksButton()!.textContent).toBe("Claude Haiku 5.5 · High");
    await press(thinksButton()!);
    await slideThinkingTo("Low");
    expect(saved).toEqual([{ by: "tako", pick: { ...elsewhere, effort: "low" } }]);
  });

  it("says which model of the service thought before a change of Speaks took the call out of that service, until the person picks a model here", async () => {
    await show(MINE);
    await act(async () => { await savePart("mine", "speaks", { from: "local" }); });
    expect(document.body.textContent).toContain("Was GLM 5.2, which only runs inside ElevenLabs.");

    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    expect(document.body.textContent).not.toContain("Was GLM 5.2");
  });

  it("waits in place while the server tries the picked model, and cannot be opened a second time meanwhile", async () => {
    let endTheTry = () => {};
    theTryEnds = new Promise((ended) => { endTheTry = ended; });
    await show(MINE);
    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    expect(thinksButton()!.getAttribute("aria-busy")).toBe("true");
    expect(thinksButton()!.textContent).toBe("Claude Sonnet 5.5");

    await press(thinksButton()!);
    expect(thinksButton()!.getAttribute("aria-expanded")).toBe("false");

    await act(async () => endTheTry());
    await settle();
    expect(thinksButton()!.getAttribute("aria-busy")).toBeNull();
    expect(thinksButton()!.textContent).toBe("Sonnet, as the server names it");
  });

  it("gives the server's reason when the try fails, and goes back to the earlier pick", async () => {
    let endTheTry = () => {};
    theTryEnds = new Promise((ended) => { endTheTry = ended; });
    refuses = "Claude Sonnet 5.5 answered without using the call's functions.";
    await show(MINE);
    await press(thinksButton()!);
    await press(row("Claude Sonnet 5.5"));
    await act(async () => endTheTry());
    await settle();
    expect(document.body.textContent).toContain("Claude Sonnet 5.5 answered without using the call's functions.");
    expect(thinksButton()!.textContent).toBe("Claude Haiku 5.5");
    expect(thinksButton()!.getAttribute("aria-busy")).toBeNull();
    expect(saved).toEqual([]);
  });

  it("lists an AI that can't be used on calls with the reason and none of its models", async () => {
    offers = [{ instanceId: "claude", engine: "claudeAgent", usesFunctions: {} }, { instanceId: "codex", engine: "codex", notOnCalls: "cannot-be-limited" }];
    await show(MINE);
    await press(thinksButton()!);
    expect(row("Claude Sonnet 5.5")).toBeDefined();
    await showAi("OpenAI");
    expect(pickerOpen().textContent).toContain("Not available for calls yet, because Tako can't limit what this AI can reach");
    expect(row("GPT-6 Luna")).toBeUndefined();
  });

  it("shows the tab of an AI that is found but not signed in, and leads to its sign-in", async () => {
    codexIsSignedIn = false;
    await show(MINE);
    await press(thinksButton()!);
    await showAi("OpenAI");
    expect(row("GPT-6 Luna")).toBeDefined();
    expect([...pickerOpen().querySelectorAll("button")].some((one) => one.textContent === "Sign in")).toBe(true);
  });

  it("names the person's own agent in place of a model when that agent decides it", async () => {
    await show({ ...MINE, models: {}, thinksUnpicked: undefined, setInAgent: { id: "a1", name: "Front desk" } });
    expect(document.body.textContent).toContain("Set in “Front desk”");
    expect(thinksButton()).toBeNull();
  });
});
