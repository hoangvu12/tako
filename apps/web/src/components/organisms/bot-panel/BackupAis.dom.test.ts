// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { letGoOfSlider, stepSliderTo } from "@/testing/slider";
import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ instances: [] as InstanceInfo[], dispatch: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({
      state: { ...original.initialState, instances: fixture.instances },
      dispatch: fixture.dispatch,
      refreshInstances: () => Promise.resolve(),
      refreshModels: () => Promise.resolve(),
    }),
  };
});
vi.mock("@/components/atoms/Avatar", () => ({ BotAvatar: () => null, TakoAvatar: () => null }));

const { MAX_BACKUPS } = await import("./BackupAis");
const { BackupsModal } = await import("@/components/organisms/settings/BackupsModal");

const engine = (instanceId: string, displayName: string, driverKind: string, models: Array<[string, string]>): InstanceInfo => ({
  instanceId, displayName, driverKind, access: "subscription", enabled: true,
  snapshot: { state: "available", version: "1", authenticated: true },
  models: { default: models[0]![0], options: models.map(([id, label]) => ({ id, label })) },
}) as unknown as InstanceInfo;

const claude = engine("claude", "Claude", "claudeAgent", [["claude-sonnet-5", "Claude Sonnet 5"]]);
const codex = engine("codex", "Codex", "codex", [["gpt-5.5", "GPT-5.5"], ["gpt-5.5-mini", "GPT-5.5 mini"]]);
const gemini = engine("gemini", "Gemini", "geminiAgent", [["gemini-3-pro", "Gemini 3 Pro"]]);

const bot = (fallback?: Bot["fallback"]): Bot => ({
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", soul: "",
  notifications: true, color: "green", unread: false, messages: [],
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  ...(fallback ? { fallback } : {}),
});

let host: HTMLDivElement;
let root: Root;
const onChange = vi.fn();
const render = (fallback?: Bot["fallback"]) => flushSync(() => root.render(createElement(BackupsModal, { bot: bot(fallback), derived: { patch: (patch: { fallback: Bot["fallback"] }) => onChange(patch.fallback) } as never, onClose: () => {} })));
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const click = (element: Element | null | undefined) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
};
const menu = () => document.querySelector<HTMLElement>("[data-model-picker-content]");
const aiTab = (id: string) => menu()?.querySelector<HTMLElement>(`[data-picker-tab="${id}"]`);
const providers = () => [...(menu()?.querySelectorAll('[role="tab"]') ?? [])].map((tab) => tab.getAttribute("data-picker-tab")).filter((id) => id !== "starred" && id !== "connect");
const marked = () => menu()?.querySelector('[data-picker-list] [data-menu-row][aria-pressed="true"]');
const modelRow = (label: string) => [...(menu()?.querySelectorAll<HTMLElement>("[data-menu-row]") ?? [])]
  .find((row) => row.getAttribute("aria-label")?.startsWith(label));

beforeEach(() => {
  fixture.instances.splice(0, fixture.instances.length, claude, codex, gemini);
  fixture.dispatch.mockReset();
  onChange.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

describe("choosing a bot's backup AIs", () => {
  it("leaves out of the automatic order an AI that only chats, and another sign-in to the same plan", () => {
    fixture.instances.push(engine("groq", "Groq", "groq", [["llama-4", "Llama 4"]]), engine("claude-2", "Claude (work)", "claudeAgent", [["claude-sonnet-5", "Claude Sonnet 5"]]));
    render();
    expect([...host.querySelectorAll("[data-backup]")].map((row) => row.getAttribute("data-backup"))).toEqual(["codex", "gemini"]);
  });

  it("adds one from the same model menu, never offering the bot's own AI", async () => {
    render([]);
    click(host.querySelector("[data-panel-action=backup-add]"));
    await settle();
    expect(menu()?.getAttribute("aria-label")).toBe("Choose a backup AI");
    expect(providers()).toEqual(["codex", "gemini"]);
    expect(marked()).toBeNull();
    click(modelRow("GPT-5.5 mini"));
    expect(onChange).toHaveBeenCalledWith([{ instanceId: "codex", model: "gpt-5.5-mini" }]);
    expect(host.querySelector("[data-panel-action=backup-add]")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("changes one in place, offering only AIs no other backup uses", async () => {
    render([{ instanceId: "codex", model: "gpt-5.5" }, { instanceId: "gemini", model: "gemini-3-pro" }]);
    const rows = host.querySelectorAll("[data-backup]");
    expect([...rows].map((row) => row.querySelector("[data-panel-action=backup-change]")?.getAttribute("aria-label")))
      .toEqual(["Backup 1: GPT-5.5", "Backup 2: Gemini 3 Pro"]);
    click(rows[0]!.querySelector("[data-panel-action=backup-change]"));
    await settle();
    expect(providers()).toEqual(["codex"]);
    expect(marked()?.textContent).toBe("GPT-5.5");
    click(modelRow("GPT-5.5 mini"));
    expect(onChange).toHaveBeenCalledWith([{ instanceId: "codex", model: "gpt-5.5-mini" }, { instanceId: "gemini", model: "gemini-3-pro" }]);
  });

  it("removes one and keeps the rest in order", () => {
    render([{ instanceId: "codex", model: "gpt-5.5" }, { instanceId: "gemini", model: "gemini-3-pro" }]);
    const remove = host.querySelector('[data-backup="codex"] [data-modal-action=backup-remove]');
    expect(remove?.getAttribute("aria-label")).toBe("Remove GPT-5.5 from backups");
    click(remove);
    expect(onChange).toHaveBeenCalledWith([{ instanceId: "gemini", model: "gemini-3-pro" }]);
  });

  it("stops offering Add at the most the bot can keep", () => {
    const full = Array.from({ length: MAX_BACKUPS }, (_, index) => ({ instanceId: `engine-${index}`, model: "m" }));
    render(full);
    expect(host.querySelectorAll("[data-backup]")).toHaveLength(MAX_BACKUPS);
    expect(host.querySelector("[data-panel-action=backup-add]")).toBeNull();
    expect(host.querySelector("[data-backup]")?.textContent).toContain("Unavailable");
  });

  it("offers the bot's own account too, without its own model, and says it shares the usage limit", async () => {
    fixture.instances.splice(0, 1, engine("claude", "Claude", "claudeAgent", [["claude-sonnet-5", "Claude Sonnet 5"], ["claude-opus-5", "Claude Opus 5"]]));
    render([]);
    click(host.querySelector("[data-panel-action=backup-add]"));
    await settle();
    expect(providers()).toEqual(["claude", "codex", "gemini"]);
    click(aiTab("codex"));
    expect(menu()!.textContent).not.toContain("Same account");
    click(aiTab("claude"));
    expect(menu()!.textContent).toContain("Same account as this bot's own AI, so it runs out at the same time.");
    expect(modelRow("Claude Sonnet 5")).toBeUndefined();
    click(modelRow("Claude Opus 5"));
    expect(onChange).toHaveBeenCalledWith([{ instanceId: "claude", model: "claude-opus-5" }]);
  });

  it("allows a second backup on one account, never the same model twice", async () => {
    render([{ instanceId: "codex", model: "gpt-5.5" }]);
    click(host.querySelector("[data-panel-action=backup-add]"));
    await settle();
    expect(providers()).toEqual(["codex", "gemini"]);
    const labels = [...menu()!.querySelectorAll("[data-menu-row]")].map((row) => row.getAttribute("aria-label") ?? "");
    expect(labels.filter((label) => label.startsWith("GPT-5.5") && !label.startsWith("GPT-5.5 mini"))).toEqual([]);
    click(modelRow("GPT-5.5 mini"));
    expect(onChange).toHaveBeenCalledWith([{ instanceId: "codex", model: "gpt-5.5" }, { instanceId: "codex", model: "gpt-5.5-mini" }]);
  });

  it("shows a backup's thinking level in its picker, and saves a new one from the slider with the picker still open", async () => {
    fixture.instances.splice(1, 1, { ...codex, capabilities: { effortLevels: ["low", "medium", "high"] } } as InstanceInfo);
    render([{ instanceId: "codex", model: "gpt-5.5", effort: "medium" }, { instanceId: "gemini", model: "gemini-3-pro" }]);
    const change = () => host.querySelectorAll("[data-backup]")[0]!.querySelector("[data-panel-action=backup-change]")!;
    click(change());
    await settle();
    expect(menu()!.querySelector("[data-picker-thinking-name]")?.textContent).toBe("Medium");
    expect(menu()!.querySelector("[data-picker-fast]")).toBeNull();
    const slider = menu()!.querySelector<HTMLInputElement>('[data-picker-thinking] input[type="range"]')!;
    stepSliderTo(slider, 3);
    letGoOfSlider(slider);
    expect(onChange).toHaveBeenLastCalledWith([{ instanceId: "codex", model: "gpt-5.5", effort: "high" }, { instanceId: "gemini", model: "gemini-3-pro" }]);
    expect(menu()).not.toBeNull();
    click(modelRow("GPT-5.5 mini"));
    expect(onChange).toHaveBeenLastCalledWith([{ instanceId: "codex", model: "gpt-5.5-mini", effort: "medium" }, { instanceId: "gemini", model: "gemini-3-pro" }]);
  });

  it("lists two backups on one account as separate rows and removes the right one", () => {
    render([{ instanceId: "codex", model: "gpt-5.5" }, { instanceId: "codex", model: "gpt-5.5-mini" }]);
    const rows = host.querySelectorAll("[data-backup]");
    expect([...rows].map((row) => row.querySelector("[data-panel-action=backup-change]")?.getAttribute("aria-label")))
      .toEqual(["Backup 1: GPT-5.5", "Backup 2: GPT-5.5 mini"]);
    click(rows[1]!.querySelector("[data-modal-action=backup-remove]"));
    expect(onChange).toHaveBeenCalledWith([{ instanceId: "codex", model: "gpt-5.5" }]);
  });

  it("closes its menu on Escape without letting the key close the panel", async () => {
    render([]);
    click(host.querySelector("[data-panel-action=backup-add]"));
    await settle();
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    flushSync(() => (document.activeElement ?? menu())!.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(menu()).toBeNull();
    expect(document.activeElement?.getAttribute("data-panel-action")).toBe("backup-add");
  });
});
