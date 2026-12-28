// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { typeInto } from "@/testing/type-into";
import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  instances: [] as InstanceInfo[],
  instanceListsHeard: 0,
  bots: [] as Bot[],
  dispatch: vi.fn(),
  refreshModels: vi.fn(() => Promise.resolve()),
  refreshInstances: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/state/store")>()),
  useStore: () => ({
    state: { instances: fixture.instances, instanceListsHeard: fixture.instanceListsHeard, bots: fixture.bots, modelVariantSessions: {}, config: {} },
    dispatch: fixture.dispatch,
    refreshInstances: fixture.refreshInstances,
    refreshModels: fixture.refreshModels,
  }),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
// the connect itself (connect-flow) has its own tests; here only that the picker starts it and shows its stages in place
const connect = vi.hoisted(() => ({ start: vi.fn(), cancel: vi.fn() }));
vi.mock("@/components/organisms/engines/SignInPill", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/organisms/engines/SignInPill")>()),
  useConnectFlow: () => ({ state: { stage: "preparing", since: Date.now() }, target: null, start: connect.start, cancel: connect.cancel,
    retry: () => {}, openAgain: () => {}, submit: () => {} }),
}));
vi.mock("@/components/atoms/Avatar", () => ({ BotAvatar: () => null, TakoAvatar: () => null }));

const { ModelPicker } = await import("./ModelPicker");

type Option = InstanceInfo["models"]["options"][number];
const claude = (options: Option[], authenticated = true): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription",
  snapshot: { state: "available", version: "2.1.300", authenticated },
  models: { default: options[0]!.id, options },
  capabilities: { effortLevels: ["low", "medium", "high"] },
});
const three: Option[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
];
const scout = (model = "claude-opus-5-5"): Bot => ({
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId: "claude", model },
});
const numbered = (count: number): Option[] => Array.from({ length: count }, (_, index) => ({ id: `model-${index}`, label: `Model ${index}` }));
/** The thread runs `threadModel` on its own; the bot's own model is `botModel`; `others` threads keep their own models too. */
function ownModelThread(threadModel: string, botModel: string, others: Array<[string, string]> = []): Bot {
  const own = (threadId: string, model: string) => ({ threadId, title: threadId, createdAt: 1, modelSelection: { instanceId: "claude", model }, followsBotModel: false });
  fixture.bots = [{ ...scout(botModel), tasks: [own("thread-scout", threadModel), ...others.map(([threadId, model]) => own(threadId, model))] }];
  return scout(threadModel);
}

let host: HTMLDivElement;
let root: Root;
const parentKey = vi.fn();
const render = (bot = scout()) => flushSync(() => root.render(createElement("div", { onKeyDown: (event: { key: string }) => parentKey(event.key) },
  createElement(ModelPicker, { bot, threadId: bot.threadId }))));
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const chip = () => host.querySelector<HTMLButtonElement>('[data-tour="model"]')!;
const menu = () => document.querySelector<HTMLElement>("[data-model-picker-content]");
const focused = () => document.activeElement as HTMLElement | null;
const press = (key: string, target: Element | null = focused(), init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  flushSync(() => target!.dispatchEvent(event));
  return event;
};
const type = (input: HTMLInputElement, value: string) => {
  typeInto(input, value);
};
const openWith = async (key: "ArrowDown" | "click") => {
  chip().focus();
  if (key === "click") flushSync(() => chip().click());
  else press(key, chip());
  await settle();
};

beforeEach(() => {
  fixture.bots = [];
  fixture.instances = [claude(three)];
  fixture.dispatch.mockReset();
  connect.start.mockReset();
  connect.cancel.mockReset();
  parentKey.mockReset();
  document.documentElement.dataset.reducedMotion = "true";
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  render();
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});


const codex = (): InstanceInfo => ({
  instanceId: "codex", driverKind: "codex", displayName: "Codex", access: "subscription",
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: "gpt-5.6", options: [{ id: "gpt-5.6", label: "GPT-5.6" }, { id: "gpt-5.5", label: "GPT-5.5" }] },
});
const click = (element: HTMLElement) => flushSync(() => element.click());
const search = () => menu()!.querySelector<HTMLInputElement>("[data-menu-search]")!;
const list = () => menu()!.querySelector<HTMLElement>("[data-picker-list]")!;
const rows = () => [...menu()!.querySelectorAll<HTMLButtonElement>("[data-picker-own-row], [data-picker-list] [data-menu-row]")];
const fastCost = () => menu()!.querySelector("[data-picker-fast-cost]")?.textContent;
const rowNames = () => rows().map((row) => row.textContent);
const row = (name: string) => rows().find((one) => one.textContent === name)!;
const markedRows = () => rows().filter((one) => one.getAttribute("aria-pressed") === "true").map((one) => one.textContent);
const tab = (id: string) => menu()!.querySelector<HTMLElement>(`[data-picker-tab="${id}"]`);
const shownTab = () => menu()!.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.getAttribute("aria-label");
const star = (name: string) => row(name).parentElement!.querySelector<HTMLButtonElement>("[data-star-toggle]");
const thinkingName = () => menu()!.querySelector("[data-picker-thinking-name]")?.textContent;
const slider = () => menu()!.querySelector<HTMLInputElement>('[data-picker-thinking] input[type="range"]');
const dragTo = (stop: number) => typeInto(slider()!, String(stop));
const letGo = () => flushSync(() => slider()!.dispatchEvent(new Event("change", { bubbles: true })));
const saved = () => fixture.dispatch.mock.calls.at(-1)?.[0] as { type: string; updateBotDefault?: boolean; selection: Bot["modelSelection"] } | undefined;

describe("the model picker", () => {
  it("opens beside its button on the AI in use, with every model listed, the one in use marked, and the search box ready", async () => {
    await openWith("click");
    expect(host.contains(menu())).toBe(false);
    expect(chip().getAttribute("aria-expanded")).toBe("true");
    expect(focused()).toBe(search());
    expect(shownTab()).toBe("Claude");
    expect(search().placeholder).toBe("Search Claude models");
    expect(rowNames()).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
    expect(markedRows()).toEqual(["Opus 5.5"]);
    expect(menu()!.querySelector("[data-picker-account-row]")).toBeNull();
    click(tab("starred")!);
    expect(list().textContent).toBe("Star a model to keep it here.");
  });

  it("keeps the list in its order when another model is the one in use", async () => {
    render(scout("claude-haiku-5-5"));
    await openWith("ArrowDown");
    expect(rowNames()).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
    expect(markedRows()).toEqual(["Haiku 5.5"]);
  });

  it("saves a clicked model for the bot, closes, and hands focus back to its button", async () => {
    await openWith("click");
    click(row("Sonnet 5.5"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", updateBotDefault: true, selection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
    expect(menu()).toBeNull();
    expect(chip().getAttribute("aria-expanded")).toBe("false");
    expect(focused()).toBe(chip());
  });

  it("closes from the model already in use without saving anything, in a chat with its own model too", async () => {
    await openWith("click");
    click(row("Opus 5.5"));
    await settle();
    expect(menu()).toBeNull();
    render(ownModelThread("claude-sonnet-5-5", "claude-opus-5-5"));
    await openWith("click");
    click(row("Sonnet 5.5"));
    await settle();
    expect(menu()).toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("goes from the search box into the list with the arrows, back up into it, and picks with Enter", async () => {
    await openWith("click");
    press("ArrowDown", search());
    expect(focused()?.textContent).toBe("Opus 5.5");
    press("ArrowUp");
    expect(focused()).toBe(search());
    press("ArrowDown");
    press("ArrowDown");
    expect(focused()?.textContent).toBe("Sonnet 5.5");
    press("Enter");
    await settle();
    expect(saved()?.selection.model).toBe("claude-sonnet-5-5");
    expect(menu()).toBeNull();
    expect(focused()).toBe(chip());
  });

  it("closes when Tab leaves its last stop, and hands focus back to the button", async () => {
    await openWith("click");
    const stops = [...menu()!.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex=\"0\"]")];
    stops.at(-1)!.focus();
    expect(press("Tab").defaultPrevented).toBe(true);
    await settle();
    expect(menu()).toBeNull();
    expect(focused()).toBe(chip());
  });
});

describe("the picker's tabs", () => {
  beforeEach(() => {
    fixture.instances = [claude(three), codex()];
    render();
  });

  it("show another AI's models from its tab, with a click or the arrow keys", async () => {
    await openWith("click");
    click(tab("codex")!);
    expect(shownTab()).toBe("OpenAI");
    expect(search().placeholder).toBe("Search OpenAI models");
    expect(rowNames()).toEqual(["GPT-5.6", "GPT-5.5"]);
    expect(markedRows()).toEqual([]);
    tab("codex")!.focus();
    press("ArrowLeft");
    expect(shownTab()).toBe("Claude");
    expect(focused()).toBe(tab("claude"));
    expect(rowNames()).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
    press("Home");
    expect(shownTab()).toBe("Starred");
    expect(search().placeholder).toBe("Search starred models");
  });

  it("save a model picked on another AI's tab", async () => {
    await openWith("click");
    click(tab("codex")!);
    click(row("GPT-5.5"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", selection: { instanceId: "codex", model: "gpt-5.5" } });
  });

  it("keep a starred model on the Starred tab until its star is taken off", async () => {
    await openWith("click");
    click(tab("codex")!);
    expect(star("GPT-5.5")!.getAttribute("aria-pressed")).toBe("false");
    click(star("GPT-5.5")!);
    expect(star("GPT-5.5")!.getAttribute("aria-pressed")).toBe("true");
    click(tab("starred")!);
    expect(rowNames()[0]).toBe("GPT-5.5");
    click(star("GPT-5.5")!);
    click(tab("codex")!);
    expect(star("GPT-5.5")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("put the person's AIs in the order they move them to with Alt and an arrow key", async () => {
    await openWith("click");
    const order = () => [...menu()!.querySelectorAll<HTMLElement>('[role="tab"]')].map((one) => one.getAttribute("aria-label"));
    expect(order()).toEqual(["Starred", "Claude", "OpenAI"]);
    tab("claude")!.focus();
    press("ArrowRight", tab("claude"), { altKey: true });
    expect(order()).toEqual(["Starred", "OpenAI", "Claude"]);
    expect(shownTab()).toBe("Claude");
    press("ArrowLeft", tab("claude"), { altKey: true });
    expect(order()).toEqual(["Starred", "Claude", "OpenAI"]);
  });
});

describe("searching in the picker", () => {
  it("looks in every AI at once, says when nothing matches, and picks the first hit on Enter", async () => {
    fixture.instances = [claude(three), codex()];
    render();
    await openWith("click");
    expect(press("Enter", search()).defaultPrevented).toBe(true);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
    type(search(), "5.5");
    expect(rowNames()).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 5.5", "GPT-5.5"]);
    expect(markedRows()).toEqual(["Opus 5.5"]);
    expect(shownTab(), "hits come from every AI, so no tab is the one shown").toBeUndefined();
    type(search(), "");
    expect(shownTab()).toBe("Claude");
    type(search(), "mistral");
    expect(rows()).toHaveLength(0);
    expect(list().textContent).toBe("No model matches “mistral”Searched all 2 of your AIs.");
    type(search(), "gpt-5.5");
    press("Enter", search());
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", selection: { instanceId: "codex", model: "gpt-5.5" } });
    expect(menu()).toBeNull();
  });

  it("clears the search with Escape before closing, keeps every Escape from the panel around it, and returns focus to the button", async () => {
    fixture.instances = [{ ...claude(numbered(14)), capabilities: {} }];
    render(scout("model-0"));
    await openWith("click");
    type(search(), "model 1");
    expect(rowNames()).toEqual(["Model 1", "Model 10", "Model 11", "Model 12", "Model 13"]);
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(search().value).toBe("");
    expect(rows()).toHaveLength(14);
    expect(menu()).not.toBeNull();
    press("Escape");
    await settle();
    expect(menu()).toBeNull();
    expect(focused()).toBe(chip());
    expect(parentKey).not.toHaveBeenCalledWith("Escape");
  });
});

describe("the thinking level", () => {
  it("is named beside its slider, changes its name while dragged, and is saved when let go, with the picker still open", async () => {
    await openWith("click");
    expect(thinkingName()).toBe("Default · the model decides");
    dragTo(3);
    expect(thinkingName()).toBe("High");
    expect(fixture.dispatch).not.toHaveBeenCalled();
    letGo();
    expect(saved()).toEqual({ type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: true,
      selection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high" } });
    expect(menu()).not.toBeNull();
  });

  it("shows on the model's button, and goes back to Default at the slider's first stop", async () => {
    render({ ...scout(), modelSelection: { instanceId: "claude", model: "claude-opus-5-5", effort: "medium" } });
    expect(chip().textContent).toBe("Claude Opus 5.5 · Medium");
    await openWith("click");
    expect(thinkingName()).toBe("Medium");
    dragTo(0);
    letGo();
    expect(saved()?.selection).toEqual({ instanceId: "claude", model: "claude-opus-5-5" });
  });

  it("is switched off, saying so, for a model that takes none", async () => {
    fixture.instances = [{ ...claude(three), capabilities: {} }];
    render();
    expect(chip().textContent).toBe("Claude Opus 5.5");
    await openWith("click");
    expect(thinkingName()).toBe("Not for this model");
    expect(slider()?.disabled ?? true).toBe(true);
  });

  it("is a row of the model's own choices where the AI names them, with Session for the AI's own setting", async () => {
    const lumen: InstanceInfo = {
      instanceId: "lumen", driverKind: "customAcp", displayName: "Lumen", access: "custom", snapshot: { state: "available" },
      capabilities: { modelVariants: true },
      models: { default: "deep", options: [{ id: "deep", label: "Deep Think", variants: [{ id: "low", label: "Low" }, { id: "max", label: "Max" }] }] },
    };
    fixture.instances = [lumen];
    render({ ...scout(), modelSelection: { instanceId: "lumen", model: "deep", variant: "low" } });
    expect(chip().textContent).toContain("Deep Think · Low");
    await openWith("click");
    expect(tab("lumen")!.textContent).toBe("L");
    const choices = () => [...menu()!.querySelectorAll<HTMLButtonElement>("[data-picker-variants] button")];
    expect(choices().map((one) => one.textContent)).toEqual(["Session", "Low", "Max"]);
    expect(thinkingName()).toBe("Low");
    expect(slider()).toBeNull();
    click(choices()[2]!);
    expect(saved()?.selection).toEqual({ instanceId: "lumen", model: "deep", variant: "max" });
    click(choices()[0]!);
    expect(saved()?.selection).toEqual({ instanceId: "lumen", model: "deep" });
  });
});

describe("fast mode", () => {
  const fastButton = () => menu()!.querySelector<HTMLButtonElement>("[data-picker-fast]");
  const withFast = (cost?: "usage-credits" | "plan-faster"): InstanceInfo => claude(three.map((option) => option.id === "claude-opus-5-5" ? { ...option, fastMode: true as const, ...(cost ? { fastModeCost: cost } : {}) } : option));

  it("has a lightning button only on a model that has it, which says what it costs and saves the press with the picker still open", async () => {
    fixture.instances = [withFast("usage-credits")];
    render();
    expect(chip().querySelector("[data-model-fast]")).toBeNull();
    await openWith("click");
    expect(fastButton()!.getAttribute("aria-pressed")).toBe("false");
    expect(fastButton()!.getAttribute("aria-label")).toBe("Fast mode: paid from usage credits");
    expect(fastCost()).toBe("Fast mode: paid from usage credits");
    click(fastButton()!);
    expect(saved()).toEqual({ type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: true,
      selection: { instanceId: "claude", model: "claude-opus-5-5", fastMode: true } });
    expect(menu()).not.toBeNull();
    render(scout("claude-sonnet-5-5"));
    expect(fastButton()).toBeNull();
    expect(fastCost()).toBeUndefined();
    expect(menu()!.querySelector("[data-picker-fast-place]")).not.toBeNull();
  });

  it("shows on the button and beside the level when on, keeps the level, and is taken off by a second press", async () => {
    fixture.instances = [withFast("plan-faster")];
    render({ ...scout(), modelSelection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high", fastMode: true } });
    expect(chip().textContent).toBe("Claude Opus 5.5 · High");
    expect(chip().querySelector("[data-model-fast]")?.getAttribute("aria-label")).toBe("Fast mode");
    await openWith("click");
    expect(thinkingName()).toBe("High · Fast mode");
    expect(fastButton()!.getAttribute("aria-pressed")).toBe("true");
    expect(fastButton()!.getAttribute("aria-label")).toBe("Fast mode: uses up your plan faster");
    dragTo(1);
    letGo();
    expect(saved()?.selection).toEqual({ instanceId: "claude", model: "claude-opus-5-5", effort: "low", fastMode: true });
    click(fastButton()!);
    expect(saved()?.selection).toEqual({ instanceId: "claude", model: "claude-opus-5-5", effort: "high" });
  });

  it("shows what a press costs beside the button while it is still off", async () => {
    fixture.instances = [withFast("plan-faster")];
    render();
    await openWith("click");
    expect(fastButton()!.getAttribute("aria-pressed")).toBe("false");
    expect(fastCost()).toBe("Fast mode: uses up your plan faster");
  });

  it("says it is for this bot only while a pick is for all bots", async () => {
    fixture.instances = [withFast("usage-credits")];
    render({ ...scout(), modelSelection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high", fastMode: true } });
    await openWith("click");
    expect(thinkingName()).toBe("High · Fast mode");
    click(menu()!.querySelector<HTMLElement>('[data-scope-pill="all"]')!);
    expect(thinkingName()).toBe("High · Fast mode for this bot only");
  });

  it("shows neither a button nor a bolt for a saved choice while the model does not have it", async () => {
    render({ ...scout(), modelSelection: { instanceId: "claude", model: "claude-opus-5-5", fastMode: true } });
    expect(chip().querySelector("[data-model-fast]")).toBeNull();
    await openWith("click");
    expect(fastButton()).toBeNull();
    expect(thinkingName()).toBe("Default · the model decides");
  });

  it("says it may cost extra when the cost is not known, and is not carried to another model by a pick", async () => {
    fixture.instances = [withFast()];
    render({ ...scout(), modelSelection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high", fastMode: true } });
    await openWith("click");
    expect(fastButton()!.getAttribute("aria-label")).toBe("Fast mode: may cost extra");
    expect(fastCost()).toBe("Fast mode: may cost extra");
    click(row("Sonnet 5.5"));
    await settle();
    expect(saved()?.selection).toEqual({ instanceId: "claude", model: "claude-sonnet-5-5", effort: "high" });
  });
});

describe("who a pick is for", () => {
  it("gives a level moved under All bots to every bot on that model, and leaves their fast mode and the other bots alone", async () => {
    const onOpus = { ...scout(), id: "wren", threadId: "thread-wren", name: "Wren", modelSelection: { instanceId: "claude", model: "claude-opus-5-5", effort: "low" as const, fastMode: true as const } };
    const onSonnet = { ...scout("claude-sonnet-5-5"), id: "moss", threadId: "thread-moss", name: "Moss" };
    fixture.bots = [scout(), onOpus, onSonnet];
    render();
    await openWith("click");
    click(menu()!.querySelector<HTMLElement>('[data-scope-pill="all"]')!);
    dragTo(3);
    letGo();
    expect(fixture.dispatch.mock.calls.map(([action]) => action).map(({ botId, threadId, updateBotDefault, selection }) => ({ botId, threadId, updateBotDefault, selection }))).toEqual([
      { botId: "scout", threadId: "thread-scout", updateBotDefault: true, selection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high" } },
      { botId: "wren", threadId: "thread-wren", updateBotDefault: true, selection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high", fastMode: true } },
    ]);
    expect(menu()).not.toBeNull();
  });

  const scopeChoices = () => [...menu()!.querySelectorAll<HTMLElement>("[data-scope-pill]")].map((one) => one.textContent);

  it("is asked of an owner on the bot's own model: this bot or all bots", async () => {
    await openWith("click");
    expect(scopeChoices()).toEqual(["This bot", "All bots"]);
    expect(list().querySelector("[data-picker-own-row]")).toBeNull();
  });

  it("is only that chat in a chat with its own model, which can also go back to the bot's", async () => {
    render(ownModelThread("claude-sonnet-5-5", "claude-opus-5-5"));
    await openWith("click");
    expect(scopeChoices()).toEqual([]);
    expect(rowNames()).toEqual(["Same as ScoutClaude Opus 5.5", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
    expect(markedRows()).toEqual(["Sonnet 5.5"]);
    click(row("Haiku 5.5"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", threadId: "thread-scout", updateBotDefault: false, selection: { instanceId: "claude", model: "claude-haiku-5-5" } });
    await openWith("click");
    click(row("Same as ScoutClaude Opus 5.5"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", threadId: "thread-scout", updateBotDefault: false, selection: { instanceId: "claude", model: "claude-opus-5-5" } });
    expect(menu()).toBeNull();
  });
});

describe("two accounts of one AI", () => {
  it("share one tab, with an Account row that lists them and switches the models shown", async () => {
    fixture.instances = [claude(three), { ...claude([three[2]!]), instanceId: "claude-work", displayName: "Work" }, codex()];
    render();
    await openWith("click");
    expect([...menu()!.querySelectorAll('[role="tab"]')].map((one) => one.getAttribute("aria-label"))).toEqual(["Starred", "Claude", "OpenAI"]);
    const accountRow = () => menu()!.querySelector<HTMLButtonElement>("[data-picker-account-row]")!;
    expect(accountRow().textContent).toBe("AccountClaude");
    click(accountRow());
    expect(rowNames()).toEqual(["Claude", "Work", "Disconnect Claude"]);
    expect(markedRows()).toEqual(["Claude"]);
    click(row("Work"));
    expect(accountRow().textContent).toBe("AccountWork");
    expect(rowNames()).toEqual(["Haiku 5.5"]);
    click(row("Haiku 5.5"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", selection: { instanceId: "claude-work", model: "claude-haiku-5-5" } });
    await openWith("click");
    click(tab("codex")!);
    expect(menu()!.querySelector("[data-picker-account-row]")).toBeNull();
  });
});

describe("two ways into one company", () => {
  it("are told apart by the tab's name and by a second line on a search hit", async () => {
    fixture.instances = [claude(three), { ...claude(three), instanceId: "claude-key", displayName: "Claude (API key)", access: "api" }];
    render();
    await openWith("click");
    expect([...menu()!.querySelectorAll('[role="tab"]')].map((one) => one.getAttribute("aria-label"))).toEqual(["Starred", "Claude", "Claude · API key"]);
    type(search(), "opus");
    expect(rowNames()).toEqual(["Opus 5.5Claude", "Opus 5.5Claude · API key"]);
  });
});

describe("an AI whose program reads signed out", () => {
  const signedOut = (): InstanceInfo => ({ ...claude(three, false), authentication: { method: "paste-code", signOut: true } });

  it("keeps its tab with its models listed, and a pick is saved like any other", async () => {
    fixture.instances = [signedOut(), codex()];
    render();
    await openWith("click");
    expect(shownTab()).toBe("Claude");
    expect(rowNames()).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
    expect(chip().textContent).toBe("Claude Opus 5.5");
    click(row("Sonnet 5.5"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", selection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  });

  it("offers a quiet way to sign in beside the search box, only on that AI's tab, which opens Connect an AI on its card", async () => {
    fixture.instances = [signedOut(), codex()];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ instances: fixture.instances })));
    try {
      render();
      await openWith("click");
      const signIn = () => menu()!.querySelector<HTMLElement>("[data-picker-sign-in]");
      click(tab("codex")!);
      expect(signIn()).toBeNull();
      click(tab("claude")!);
      expect(signIn()!.textContent).toBe("Sign in");
      click(signIn()!);
      await settle();
      expect(menu()).toBeNull();
      expect(document.querySelector('[data-connect-ai] [data-funnel-ai="claude"]')!.getAttribute("aria-pressed")).toBe("true");
      expect(document.querySelector('[data-connect-ai] [data-funnel-ai-connect="claude"]')).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("has no tab while its program is not found on this computer", async () => {
    fixture.instances = [{ ...claude(three), snapshot: { state: "unavailable" } } as InstanceInfo, codex()];
    render({ ...scout(), modelSelection: { instanceId: "codex", model: "gpt-5.5" } });
    await openWith("click");
    expect([...menu()!.querySelectorAll('[role="tab"]')].map((one) => one.getAttribute("aria-label"))).toEqual(["Starred", "OpenAI"]);
  });
});

describe("the + beside the tabs", () => {
  it("is a door to Settings > Models, with no list of its own", async () => {
    render();
    await openWith("click");
    const more = menu()!.querySelector<HTMLElement>("[data-picker-more]")!;
    expect(more.getAttribute("aria-label")).toBe("Connect another AI");
    expect(more.getAttribute("role")).toBeNull();
    click(more);
    await settle();
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true }));
  });
});

describe("an OpenCode model typed by hand", () => {
  const typed = "venice/deepseek-v4-1-flash-uncensored";
  const opencode: InstanceInfo = {
    instanceId: "opencode", driverKind: "opencodeGo", displayName: "OpenCode", access: "subscription",
    snapshot: { state: "available", version: "1.19.4", authenticated: true },
    models: { default: "opencode/big-pickle", options: [{ id: "opencode/big-pickle", label: "Zen · Big Pickle" }] },
  };
  const onOpenCode = (model: string): Bot => ({ ...scout(), modelSelection: { instanceId: "opencode", model } });

  it("is picked from the search box and then named as typed by hand", async () => {
    fixture.instances = [opencode];
    render(onOpenCode("opencode/big-pickle"));
    await openWith("click");
    type(document.querySelector<HTMLInputElement>("[data-menu-search]")!, typed);
    const row = [...document.querySelectorAll<HTMLElement>("[data-menu-row]")].find((candidate) => candidate.textContent?.includes("typed by hand"))!;
    flushSync(() => row.click());
    await settle();
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "setModel", selection: { instanceId: "opencode", model: `typed::${typed}` } }));
    render(onOpenCode(`typed::${typed}`));
    expect(chip().textContent).toContain(`${typed} · typed by hand`);
  });
});

describe("the menu's motion", () => {
  it("pops in from its chip, and pops out held out of reach before it goes", async () => {
    delete document.documentElement.dataset.reducedMotion;
    await openWith("click");
    expect(menu()!.style.transformOrigin).not.toBe("");
    const outside = document.createElement("button");
    document.body.append(outside);
    flushSync(() => outside.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(menu()!.classList.contains("animate-pop-out")).toBe(true);
    expect(menu()!.hasAttribute("inert")).toBe(true);
    expect(menu()!.getAttribute("aria-hidden")).toBe("true");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(menu()).toBeNull();
    outside.remove();
  });
});

describe("the floating picker and the pointer", () => {
  it("stays open for a click inside its portal and closes for one outside, without taking focus", async () => {
    await openWith("click");
    flushSync(() => rows()[0]!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(menu()).not.toBeNull();
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    flushSync(() => outside.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await settle();
    expect(menu()).toBeNull();
    expect(focused()).toBe(outside);
    outside.remove();
  });

  it("follows its button to where it settles once the panel around it finishes sliding in", async () => {
    let right = 980;
    vi.spyOn(chip(), "getBoundingClientRect").mockImplementation(() =>
      ({ left: right - 80, right, top: 40, bottom: 72, width: 80, height: 32, x: right - 80, y: 40, toJSON: () => ({}) }) as DOMRect);
    await openWith("click");
    expect(menu()!.style.left).toBe(`${980 - 320}px`);
    right = 952;
    flushSync(() => chip().parentElement!.dispatchEvent(new Event("animationend", { bubbles: true })));
    expect(menu()!.style.left).toBe(`${952 - 320}px`);
    right = 900;
    flushSync(() => menu()!.dispatchEvent(new Event("animationend", { bubbles: true })));
    expect(menu()!.style.left).toBe(`${952 - 320}px`);
  });

  it("moves the keyboard highlight to the row under the mouse once the keyboard is in the list", async () => {
    await openWith("click");
    press("ArrowDown", search());
    flushSync(() => rows()[1]!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })));
    expect(focused()).toBe(rows()[1]);
  });
});

describe("a model the organization turned off", () => {
  const blockedThree: Option[] = three.map((option) => option.id === "claude-sonnet-5-5" ? { ...option, orgBlocked: true } : option);
  const blocked = () => list().querySelector<HTMLButtonElement>("[data-org-blocked]")!;

  it("stays listed, switched off, with the reason, and cannot be picked", async () => {
    fixture.instances = [claude(blockedThree)];
    render();
    await openWith("click");
    expect(blocked().disabled).toBe(true);
    expect(blocked().textContent).toBe("Sonnet 5.5Turned off by your organization");
    click(blocked());
    await settle();
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
    expect(star("Opus 5.5")).not.toBeNull();
    expect(blocked().parentElement!.querySelector("[data-star-toggle]")).toBeNull();
  });

  it("is passed over by the arrows", async () => {
    fixture.instances = [claude(blockedThree)];
    render();
    await openWith("click");
    press("ArrowDown", search());
    press("ArrowDown");
    expect(focused()?.textContent).toBe("Haiku 5.5");
  });

  it("is marked on the model's button when it is the one in use", () => {
    fixture.instances = [claude(blockedThree)];
    render(scout("claude-sonnet-5-5"));
    expect(chip().querySelector("[data-model-attention]")).not.toBeNull();
    expect(chip().title).toContain("Turned off by your organization");
  });
});

describe("OpenCode's free models in the picker", () => {
  const freeModels: Option[] = [
    { id: "opencode/beam-free", label: "Zen · Beam Free" },
    { id: "opencode/glm-5.3-flash-free", label: "Zen · Glm 5.3 Flash Free" },
    { id: "opencode/minimax-m3.1-flash-free", label: "Zen · Minimax M3.1 Flash Free" },
    { id: "opencode/longcat-2.5-free", label: "Zen · Longcat 2.5 Free" },
    { id: "opencode/claude-opus-5", label: "Zen · Claude Opus 5" },
    { id: "opencode/gpt-6-sol", label: "Zen · GPT 6 Sol" },
  ];
  const openCode = (): InstanceInfo => ({
    instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode", access: "subscription",
    snapshot: { state: "available", version: "2.3.0", authenticated: true, freeFallback: true },
    models: { default: "opencode/beam-free", options: freeModels },
  });
  const onFree = (model = "opencode/beam-free"): Bot => ({ ...scout(), modelSelection: { instanceId: "opencodeGo", model } });
  const everyFree = ["Free model", "Glm 5.3 Flash Free", "Minimax M3.1 Flash Free", "Longcat 2.5 Free"];

  beforeEach(() => {
    fixture.instances = [openCode(), claude(three)];
  });

  it("reads Free model on the default, then lists the free models by name, never a paid one", async () => {
    render(onFree());
    expect(chip().textContent).toBe("Free model");
    await openWith("click");
    expect(shownTab()).toBe("OpenCode");
    expect(rowNames()).toEqual(everyFree);
    expect(markedRows()).toEqual(["Free model"]);
  });

  it("keeps Free model first under a free model picked by name, without a star, and picks either", async () => {
    render(onFree("opencode/glm-5.3-flash-free"));
    expect(chip().textContent).toBe("Glm 5.3 Flash Free");
    await openWith("click");
    expect(rowNames()).toEqual(everyFree);
    expect(markedRows()).toEqual(["Glm 5.3 Flash Free"]);
    expect(list().querySelectorAll("[data-star-toggle]")).toHaveLength(3);
    expect(star("Free model")).toBeNull();
    click(row("Minimax M3.1 Flash Free"));
    await settle();
    expect(saved()).toMatchObject({ type: "setModel", selection: { instanceId: "opencodeGo", model: "opencode/minimax-m3.1-flash-free" } });
  });
});

describe("a ChatGPT plan account that is signed out", () => {
  const plan = (authenticated: boolean): InstanceInfo => ({
    instanceId: "chatgpt", driverKind: "codex", displayName: "ChatGPT plan", access: "subscription",
    snapshot: { state: "available", authenticated, chatgptPlan: true },
    authentication: { method: "browser-pkce" },
    models: { default: "gpt-6-sol", options: [{ id: "gpt-6-sol", label: "GPT-6 Sol" }] },
  });
  const tabNames = () => [...menu()!.querySelectorAll('[role="tab"]')].map((one) => one.getAttribute("aria-label"));

  it("has no tab, because the app holds that sign-in and nothing would answer, and gets its tab once signed in", async () => {
    fixture.instances = [claude(three), plan(false)];
    render();
    await openWith("click");
    expect(tabNames()).toEqual(["Starred", "Claude"]);
    flushSync(() => root.render(null));
    fixture.instances = [claude(three), plan(true)];
    render();
    await openWith("click");
    click(tab("chatgpt")!);
    expect(rowNames()).toEqual(["GPT-6 Sol"]);
  });
});

it("the failed-check note goes once the engines are read again", async () => {
  const empty: InstanceInfo = { ...claude(three), models: { default: "", options: [] } };
  fixture.instances = [empty];
  fixture.refreshInstances.mockImplementation(() => Promise.reject(new Error("The Claude app didn't answer.")));
  render();
  await openWith("click");
  click(list().querySelector<HTMLButtonElement>("[data-picker-refresh]")!);
  await settle();
  await settle();
  expect(menu()!.querySelector("[role=alert]")).not.toBeNull();
  fixture.instanceListsHeard += 1;
  render();
  await settle();
  expect(menu()!.querySelector("[role=alert]")).toBeNull();
  expect(menu()!.textContent).toContain("No models to show here yet.");
});
