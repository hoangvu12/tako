// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { PartsServiceId, Thinks, ThinksPick } from "../../../../../../../packages/shared/voice-presets";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type InstanceInfo } from "@/state/store";
import { ThinksPicker } from "./ThinksPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const ai = (instanceId: string, driverKind: string, displayName: string, models: Array<[string, string]>, more: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId, driverKind, displayName, access: "subscription",
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: models[0]![0], options: models.map(([id, label]) => ({ id, label })) },
  ...more,
});
const CLAUDE = ai("claude", "claudeAgent", "Claude", [["claude-haiku-5-5", "Claude Haiku 5.5"], ["claude-sonnet-5-5", "Claude Sonnet 5.5"]], { capabilities: { effortLevels: ["low", "medium", "high"] } as InstanceInfo["capabilities"] });
const CODEX = ai("codex", "codex", "Codex", [["gpt-6-luna", "GPT-6 Luna"], ...Array.from({ length: 12 }, (_, at): [string, string] => [`gpt-6-nova-${at}`, `GPT-6 Nova ${at}`])]);
const OPENCODE: InstanceInfo = { ...ai("opencode", "opencodeGo", "OpenCode", [["kimi", "Kimi"]]), capabilities: { modelVariants: true } as InstanceInfo["capabilities"] };
OPENCODE.models.options[0]!.variants = [{ id: "low", label: "Low" }, { id: "high", label: "High" }];
CLAUDE.models.options[0]!.fastMode = true;
const HAIKU: Thinks = { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5" } };
const ELEVENLABS_ANSWERS = { models: [{ id: "glm-52", name: "GLM 5.2" }, { id: "gemini-4-flash", name: "Gemini 4 Flash" }], recommended: "glm-52", picked: null, inUse: "glm-52" };

let root: Root;
let asked: Array<{ method: string; path: string }>;
let picks: Thinks[];
let elevenLabsAnswers: object;
let ais: InstanceInfo[];
let thinksOffers: object[];

async function answer(path: string, init?: RequestInit): Promise<Response> {
  asked.push({ method: init?.method ?? "GET", path });
  if (path.startsWith("/api/instances")) return Response.json({ instances: ais });
  if (path === "/api/voice/services") return Response.json({ services: [{ id: "elevenlabs", calls: true, dictation: true, configured: true, models: ["answering"] }] });
  if (path === "/api/voice/parts") return Response.json({ thinks: thinksOffers, hears: [], speaks: [] });
  if (path === "/api/voice/services/elevenlabs/models/answering") return Response.json(elevenLabsAnswers);
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });

function Row({ thinks, name, itsOwnModels, answersUnpicked, leavesWithAnotherAi }: { thinks: Thinks; name: string; itsOwnModels: PartsServiceId | null; answersUnpicked?: ThinksPick; leavesWithAnotherAi?: string }) {
  const { state, dispatch } = useStore();
  useEffect(() => {
    dispatch({ type: "instances", instances: ais });
    dispatch({ type: "configStatus", config: { voice: { models: {}, elevenLabsAgent: null } } as ConfigStatus });
  }, [dispatch]);
  if (!state.config) return null;
  return createElement(ThinksPicker, { thinks, answersUnpicked, leavesWithAnotherAi, name, label: "Thinks", itsOwnModels, onPick: (next: Thinks) => { picks.push(next); } });
}

async function show(thinks: Thinks, name: string, itsOwnModels: PartsServiceId | null = null, answersUnpicked?: ThinksPick, leavesWithAnotherAi?: string): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Row, { thinks, name, itsOwnModels, answersUnpicked, leavesWithAnotherAi }))));
  await settle();
}

const thinksButton = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Thinks: "]')!;
const pickerOpen = () => [...document.querySelectorAll('[role="dialog"][aria-label="Choose model"]')].at(-1) ?? null;
const offered = () => [...pickerOpen()!.querySelectorAll<HTMLButtonElement>("button[data-menu-row]:not([data-picker-more])")];
const row = (label: string) => offered().find((one) => (one.getAttribute("aria-label") ?? one.textContent) === label)!;
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const openIt = () => press(thinksButton());
const showAi = (name: string) => press(pickerOpen()!.querySelector(`[role="tab"][aria-label="${name}"]`)!);
const tabs = () => [...pickerOpen()!.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute("aria-label"));
async function slideThinkingTo(level: string): Promise<void> {
  const slider = pickerOpen()!.querySelector<HTMLInputElement>('input[type="range"]')!;
  const names = ["Default", "Low", "Medium", "High"];
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, String(names.indexOf(level)));
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { slider.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
}
const changes = () => asked.filter(({ method, path }) => method !== "GET" && path !== "/api/instances/refresh-models");

async function type(text: string): Promise<void> {
  const search = pickerOpen()!.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, text);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  asked = [];
  picks = [];
  elevenLabsAnswers = ELEVENLABS_ANSWERS;
  ais = [CLAUDE, CODEX, OPENCODE];
  thinksOffers = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("the model that thinks on a call", () => {
  it("is picked from every AI the person has, and the pick names its AI without changing any bot", async () => {
    await show(HAIKU, "Claude Haiku 5.5");
    expect(thinksButton().textContent).toBe("Claude Haiku 5.5");
    expect(thinksButton().getAttribute("aria-expanded")).toBe("false");

    await act(async () => { thinksButton().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); });
    await settle();
    expect(row("Claude Sonnet 5.5")).toBeDefined();

    await showAi("OpenAI");
    await press(row("GPT-6 Luna"));
    expect(picks).toEqual([{ by: "tako", pick: { instanceId: "codex", engine: "codex", model: "gpt-6-luna" } }]);
    expect(thinksButton().getAttribute("aria-expanded")).toBe("false");
    expect(changes()).toEqual([]);
    expect(Object.keys(localStorage).filter((key) => key.toLowerCase().includes("recent"))).toEqual([]);
  });

  it("offers Sign in at a signed-out AI that calls can use, and not at one they cannot use", async () => {
    const signedOut = (one: InstanceInfo): InstanceInfo => ({ ...one, snapshot: { ...one.snapshot, authenticated: false } });
    ais = [signedOut(CLAUDE), signedOut(CODEX), OPENCODE];
    thinksOffers = [{ instanceId: "claude", engine: "claudeAgent", usesFunctions: {} }, { instanceId: "codex", engine: "codex", notOnCalls: "cannot-be-limited" }];
    await show(HAIKU, "Claude Haiku 5.5");
    await openIt();
    const signInOffered = () => [...pickerOpen()!.querySelectorAll("button")].some((button) => button.textContent === "Sign in");

    await showAi("Claude");
    expect(signInOffered()).toBe(true);

    await showAi("OpenAI");
    expect(pickerOpen()!.textContent).toContain("Not available for calls yet");
    expect(signInOffered()).toBe(false);
  });

  it("takes its thinking level in the same picker and shows it beside the model", async () => {
    await show({ by: "tako", pick: { ...HAIKU.pick!, effort: "high" } }, "Claude Haiku 5.5");
    expect(thinksButton().textContent).toBe("Claude Haiku 5.5 · High");

    await openIt();
    await slideThinkingTo("Low");
    expect(picks).toEqual([{ by: "tako", pick: { ...HAIKU.pick!, effort: "low" } }]);
    expect(changes()).toEqual([]);
  });

  it("switches fast mode on for a model that has it, and off again", async () => {
    await show(HAIKU, "Claude Haiku 5.5");
    await openIt();
    await press(pickerOpen()!.querySelector("[data-picker-fast]")!);
    act(() => root.unmount());
    await show({ by: "tako", pick: { ...HAIKU.pick!, fastMode: true } }, "Claude Haiku 5.5");
    await openIt();
    await press(pickerOpen()!.querySelector("[data-picker-fast]")!);
    expect(picks).toEqual([{ by: "tako", pick: { ...HAIKU.pick!, fastMode: true } }, HAIKU]);
  });

  it("offers a service's own models first inside that service's preset, and searching narrows both lists", async () => {
    await show({ by: "service", service: "elevenlabs" }, "GLM 5.2", "elevenlabs");
    await openIt();
    expect(tabs()).toEqual(["Starred", "ElevenLabs", "Claude", "OpenAI", "OpenCode"]);
    expect(offered().map((one) => one.textContent)).toEqual(["GLM 5.2Recommended", "Gemini 4 Flash"]);
    expect(row("GLM 5.2Recommended").getAttribute("aria-pressed")).toBe("true");
    expect(pickerOpen()!.textContent).toContain("From ElevenLabs");

    const search = pickerOpen()!.querySelector("input")!;
    await act(async () => { search.focus(); search.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); });
    expect(document.activeElement?.textContent).toBe("GLM 5.2Recommended");

    await type("flash");
    expect(offered().map((one) => one.textContent)).toEqual(["Gemini 4 Flash"]);
    await type("luna");
    expect(offered().map((one) => one.getAttribute("aria-label"))).toEqual(["GPT-6 Luna · OpenAI"]);
    await type("flash");
    expect(pickerOpen()!.textContent).not.toContain("Nothing matches");

    await type("");
    await press(row("Gemini 4 Flash"));
    await openIt();
    await press(row("GLM 5.2Recommended"));
    expect(picks).toEqual([{ by: "service", service: "elevenlabs", model: "gemini-4-flash" }, { by: "service", service: "elevenlabs" }]);
  });

  it("ticks the model that answers while the person has picked none, and pressing it keeps it", async () => {
    await show({ by: "tako" }, "Claude Haiku 5.5", null, HAIKU.pick);
    expect(thinksButton().getAttribute("aria-label")).toBe("Thinks: Claude Haiku 5.5");
    await openIt();
    await press(pickerOpen()!.querySelector('button[data-menu-row][aria-pressed="true"]')!);
    expect(picks).toEqual([HAIKU]);
  });

  it("offers the levels an AI lists on the model itself, and saves the one picked", async () => {
    await show({ by: "tako", pick: { instanceId: "opencode", engine: "opencodeGo", model: "kimi" } }, "Kimi");
    await openIt();
    await press([...pickerOpen()!.querySelectorAll("[data-picker-variants] button")].find((one) => one.textContent === "High")!);
    expect(picks).toEqual([{ by: "tako", pick: { instanceId: "opencode", engine: "opencodeGo", model: "kimi", variant: "high" } }]);
  });

  it("keeps the thinking level when the person picks another model of the same AI", async () => {
    await show({ by: "tako", pick: { ...HAIKU.pick!, effort: "high" } }, "Claude Haiku 5.5");
    await openIt();
    await press(row("Claude Sonnet 5.5"));
    expect(picks).toEqual([{ by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-sonnet-5-5", effort: "high" } }]);
  });

  it("marks the service's usual model as recommended and says at every AI that a pick there leaves the preset", async () => {
    await show({ by: "service", service: "elevenlabs" }, "GLM 5.2", "elevenlabs", undefined, "Leaves the ElevenLabs preset");
    await openIt();
    expect(row("GLM 5.2Recommended").getAttribute("aria-pressed")).toBe("true");
    for (const name of ["OpenAI", "OpenCode", "Claude"]) {
      await showAi(name);
      expect(pickerOpen()!.textContent).toContain("Leaves the ElevenLabs preset");
    }
    await press(row("Claude Sonnet 5.5"));
    expect(picks).toEqual([{ by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-sonnet-5-5" } }]);
  });

  it("says that the saved model is no longer offered, ticks the recommended one and no longer lists the old one", async () => {
    await show({ by: "service", service: "elevenlabs", model: "glm-4" }, "GLM 5.2", "elevenlabs");
    await openIt();
    expect(pickerOpen()!.textContent).toContain("glm-4 is no longer offered. Calls use the recommended model.");
    expect(row("GLM 5.2Recommended").getAttribute("aria-pressed")).toBe("true");
  });

  it("says that the service's list could not be read and reads it again on Try again", async () => {
    elevenLabsAnswers = { models: [{ id: "glm-52", name: "GLM 5.2" }], recommended: "glm-52", picked: null, inUse: "glm-52", trouble: "network" };
    await show({ by: "service", service: "elevenlabs" }, "GLM 5.2", "elevenlabs");
    await openIt();
    expect(pickerOpen()!.textContent).toContain("Couldn't load the model list. Calls keep this model.");

    elevenLabsAnswers = ELEVENLABS_ANSWERS;
    await press([...pickerOpen()!.querySelectorAll("button")].find((button) => button.textContent === "Try again")!);
    expect(row("Gemini 4 Flash")).toBeDefined();
    expect(pickerOpen()!.textContent).not.toContain("Couldn't load the model list.");
  });
});
