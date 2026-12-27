import { describe, expect, it, vi } from "vite-plus/test";
import type { InstanceInfo, ModelSelection } from "@/state/store";
import { starKey, toggleStar, parseStarred } from "./starred-models";
import { withRecent } from "./recent-models";
import { modelPickerTabs, STARRED_TAB } from "./model-picker-tabs";
import { answeringModelName, connectCardOf, isAutoFreeModel, modelName, providerName, withoutFoundTwins } from "./simple-model-menu";

vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});

type Picker = ReturnType<typeof modelPickerTabs>;
type Option = InstanceInfo["models"]["options"][number];

const claudeModels: Option[] = [
  { id: "sonnet-5", label: "Claude Sonnet 5" },
  { id: "fable-5-1", label: "Claude Fable 5.1" },
  { id: "fable-5", label: "Claude Fable 5" },
  { id: "opus-5-5", label: "Claude Opus 5.5" },
  { id: "opus-5", label: "Claude Opus 5" },
  { id: "haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "haiku-5", label: "Claude Haiku 5" },
  { id: "sonnet-4-5", label: "Claude Sonnet 4.5" },
];
const engine = (instanceId: string, driverKind: string, displayName: string, access: InstanceInfo["access"], options: Option[], extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId, driverKind, displayName, access,
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: options.find((option) => !option.custom)?.id ?? "", options },
  ...extra,
});
const claude = (extra: Partial<InstanceInfo> = {}, options = claudeModels) => engine("claude", "claudeAgent", "Claude", "subscription", options, { ...extra, models: { default: "sonnet-5", options } });
const codex = engine("codex", "codex", "Codex", "subscription", [{ id: "gpt-5.6", label: "GPT-5.6" }, { id: "gpt-5.6-mini", label: "GPT-5.6 mini" }, { id: "gpt-5.5", label: "GPT-5.5" }]);
const cursor = engine("cursor", "cursorAgent", "Cursor", "subscription", [{ id: "auto", label: "Auto" }]);
const openaiKey = engine("openai", "openai-compat", "OpenAI", "api", [{ id: "gpt-5.6", label: "GPT-5.6" }]);
const claudeKey = engine("claudeApi", "claudeAgent", "Claude (API key)", "api", claudeModels.slice(0, 2));
const pi = engine("pi", "piAgent", "pi", "custom", [
  { id: "llama", label: "Llama 4", custom: true },
  { id: "gemma", label: "Gemma 4", custom: true, loaded: true },
]);
const sonnet: ModelSelection = { instanceId: "claude", model: "sonnet-5" };

function picker(listed: InstanceInfo[], options: Partial<Parameters<typeof modelPickerTabs>[0]> = {}): Picker {
  return modelPickerTabs({
    instances: listed, listed, selection: sonnet,
    bot: { name: "Pepper", selection: sonnet },
    query: "", probing: new Set(), loading: false,
    ...options,
  });
}
const body = (built: Picker, tab = 0, account = 0) => built.tabs[tab]!.accounts[account]!.body;
const rows = (built: Picker, tab = 0, account = 0) => {
  const found = body(built, tab, account);
  return found.kind === "models" ? found.rows.map((row) => row.label) : [];
};
const hits = (built: Picker) => built.hits?.map((hit) => [hit.provider, hit.row.label]);
const everyClaude = ["Sonnet 5", "Fable 5.1", "Fable 5", "Opus 5.5", "Opus 5", "Haiku 5.5", "Haiku 5", "Sonnet 4.5"];

describe("the model picker's tabs", () => {
  it("lists every model of an AI in short names, its default first, in the same order whatever is picked", () => {
    expect(rows(picker([claude()]))).toEqual(everyClaude);
    const onOpus = picker([claude()], { selection: { instanceId: "claude", model: "opus-5" } });
    expect(rows(onOpus)).toEqual(everyClaude);
    const found = body(onOpus);
    expect(found.kind === "models" && found.rows.filter((row) => row.current).map((row) => row.label)).toEqual(["Opus 5"]);
    const defaultLater = picker([engine("claude", "claudeAgent", "Claude", "subscription", claudeModels, { models: { default: "opus-5", options: claudeModels } })]);
    expect(rows(defaultLater).slice(0, 3)).toEqual(["Opus 5", "Sonnet 5", "Fable 5.1"]);
  });

  it("gives each AI one tab, sign-ins first, then API keys and local engines, and opens on the one in use", () => {
    const built = picker([codex, openaiKey, pi, claude(), claudeKey]);
    expect(built.tabs.map((tab) => tab.id)).toEqual(["codex", "claude", "openai", "claudeApi", "pi"]);
    expect(built.tabs.map((tab) => tab.accounts[0]!.label)).toEqual(["OpenAI", "Claude", "OpenAI · API key", "Claude · API key", "pi"]);
    expect(built.picked).toBe("claude");
    expect(rows(built, 0)).toEqual(["GPT-5.6", "GPT-5.6 mini", "GPT-5.5"]);
    expect(picker([codex, claude()], { selection: { instanceId: "gone", model: "x" } }).picked).toBe("codex");
    expect(picker([]).picked).toBe(STARRED_TAB);
  });

  it("keeps the person's order of AIs, even for the one in use", () => {
    expect(picker([claude(), codex, openaiKey], { order: ["openai", "codex"] }).tabs.map((tab) => tab.id)).toEqual(["openai", "codex", "claude"]);
  });

  it("puts the signed-in accounts of one AI behind one tab, opened on the account in use, and one whose program reads signed out stays there with its models", () => {
    const work = engine("claude-work", "claudeAgent", "Work", "subscription", claudeModels.slice(0, 2));
    const home = { ...engine("claude-home", "claudeAgent", "Home", "subscription", claudeModels.slice(0, 2)),
      snapshot: { state: "available" as const, authenticated: false } };
    const built = picker([claude(), work, home, codex], { selection: { instanceId: "claude-work", model: "sonnet-5" } });
    expect(built.tabs.map((tab) => [tab.id, tab.accounts.map((account) => account.label), tab.home])).toEqual([
      ["family:claude", ["Claude", "Claude · Work", "Claude · Home"], 1], ["codex", ["OpenAI"], 0],
    ]);
    expect(built.picked).toBe("family:claude");
    expect(built.tabs[0]!.accounts[1]).toMatchObject({ provider: "Claude", account: "Work" });
    expect(built.tabs[0]!.accounts[2]).toMatchObject({ account: "Home", readsSignedOut: true });
    expect(rows(built, 0, 2)).toEqual(["Sonnet 5", "Fable 5.1"]);
    expect(picker([claude(), work, home, codex], { selection: { instanceId: "claude-home", model: "sonnet-5" } }).picked).toBe("family:claude");
  });

  it("lists the models of a program that reads signed out, gives no tab to one that is not installed or whose sign-in the app holds, and says when nothing is listed yet", () => {
    const missing = { ...cursor, snapshot: { state: "unavailable" as const, reason: "not found" } };
    const signedOut = { ...codex, snapshot: { state: "available" as const, authenticated: false } };
    const plan = (authenticated: boolean) => engine(authenticated ? "chatgpt" : "chatgpt-out", "codex", "ChatGPT plan", "subscription", [],
      { snapshot: { state: "available", authenticated, chatgptPlan: true } });
    const built = picker([claude(), missing, signedOut, plan(true), plan(false)]);
    expect(Object.fromEntries(built.groups.map((group) => [group.instance.instanceId, group.body]))).toEqual({
      claude: expect.objectContaining({ kind: "models" }), codex: expect.objectContaining({ kind: "models", signInForOwn: false }),
      chatgpt: { kind: "empty", loading: false },
    });
    expect(rows(built, 1)).toEqual(["GPT-5.6", "GPT-5.6 mini", "GPT-5.5"]);
    expect(built.groups.find((group) => group.instance.instanceId === "codex")?.readsSignedOut).toBe(true);
    expect(built.groups.find((group) => group.instance.instanceId === "claude")?.readsSignedOut).toBeUndefined();
  });

  it("hands a sign-in over to that AI's own card in Connect an AI", () => {
    const signedOut = { ...codex, snapshot: { state: "available" as const, authenticated: false } };
    const listed = [claude(), signedOut, cursor];
    expect(connectCardOf(listed, signedOut)).toBe("chatgpt");
    expect(connectCardOf(listed, listed[0]!)).toBe("claude");
  });

  it("says an AI is loading its models while it lists them, and that it lists none after", () => {
    const unlisted = claude({}, []);
    expect(body(picker([unlisted], { refreshing: "claude" }))).toEqual({ kind: "empty", loading: true });
    expect(body(picker([unlisted]))).toEqual({ kind: "empty", loading: false });
    expect(body(picker([unlisted], { refreshFailed: "claude" }))).toEqual({ kind: "empty", loading: false, failed: true });
  });

  it("keeps an AI whose model list didn't load as its own tab, with one line saying why", () => {
    const dagon = (problem: InstanceInfo["modelsProblem"]) => engine("dagon", "openai-compat", "Dagon", "api", [], { modelsProblem: problem });
    const line = (built: Picker) => { const found = body(built, 1); return found.kind === "empty" ? found.problem : undefined; };
    expect(picker([claude(), dagon("region")]).tabs[1]!.accounts[0]).toMatchObject({ label: "Dagon · API key", body: { kind: "empty", loading: false } });
    expect(line(picker([claude(), dagon("region")]))!.line).toBe("Dagon doesn't serve the place this computer is in. Ask Dagon to allow it, or pick another AI.");
    expect(line(picker([claude(), dagon("auth")]))!.line).toBe("Dagon didn't accept the key. Check it in settings, under models.");
    expect(line(picker([claude(), dagon("unreachable")]))!.line).toBe("Couldn't reach Dagon to get its models. Check its address, or try again in a bit.");
    expect(line(picker([claude(), dagon(undefined)]))).toBeUndefined();
    const searched = picker([claude(), dagon("region")], { query: "son" });
    expect(searched.tabs.map((tab) => tab.id)).toEqual(["claude", "dagon"]);
    expect(hits(searched)).toEqual([["Claude", "Sonnet 5"], ["Claude", "Sonnet 4.5"]]);
  });

  it("lists every model of a program that reads signed out, and only the local ones of an account whose sign-in the app holds, with a way to sign in for its own", () => {
    const local: Option = { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true };
    const signedOut = claude({ snapshot: { state: "available", authenticated: false } }, [...claudeModels, local]);
    const own = picker([signedOut]);
    expect(rows(own)).toEqual([...everyClaude, "qwen3 (Ollama)"]);
    expect(body(own)).toMatchObject({ kind: "models", signInForOwn: false });
    const plan = engine("chatgpt", "codex", "ChatGPT plan", "subscription", [{ id: "gpt-5.6", label: "GPT-5.6" }, local],
      { snapshot: { state: "available", authenticated: false, chatgptPlan: true } });
    const held = picker([plan]);
    expect(rows(held)).toEqual(["qwen3 (Ollama)"]);
    expect(body(held)).toMatchObject({ kind: "models", signInForOwn: true });
  });

  it("marks local models apart only where an AI mixes them with its own", () => {
    const withLocal = claude({}, [...claudeModels.slice(0, 2), { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }]);
    expect(body(picker([withLocal]))).toMatchObject({ localFrom: 2 });
    expect(body(picker([claude(), pi]), 1)).toMatchObject({ localFrom: null });
  });

  it("says it is looking for local models while an AI with none yet is probed", () => {
    expect(body(picker([claude()], { probing: new Set(["claude"]) }))).toMatchObject({ probing: true });
    const withLocal = claude({}, [...claudeModels, { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }]);
    expect(body(picker([withLocal], { probing: new Set(["claude"]) }))).toMatchObject({ probing: false });
  });

  it("tells same-named models apart by their route", () => {
    const routes = engine("pi", "piAgent", "pi", "custom", [
      { id: "anthropic/sonnet", label: "Claude Sonnet 4.5", custom: true, provider: "anthropic" },
      { id: "bedrock/sonnet", label: "Claude Sonnet 4.5", custom: true, provider: "amazon-bedrock" },
      { id: "openai/gpt", label: "GPT-5.6", custom: true, provider: "openai" },
    ]);
    const found = body(picker([claude(), routes]), 1);
    expect(found.kind === "models" && found.rows.map((row) => [row.label, row.route])).toEqual([
      ["Claude Sonnet 4.5", "anthropic"], ["Claude Sonnet 4.5", "amazon-bedrock"], ["GPT-5.6", undefined],
    ]);
  });

  it("offers the bot's model back to a chat with its own, and still lists that model under its AI", () => {
    const own = picker([claude(), codex], { bot: { name: "Pepper", selection: { instanceId: "codex", model: "gpt-5.6" }, follows: false } });
    expect(own.follow).toBe(true);
    expect(rows(own, 1)).toEqual(["GPT-5.6", "GPT-5.6 mini", "GPT-5.5"]);
    expect(picker([claude()], { bot: { name: "Pepper", selection: sonnet, follows: true } }).follow).toBe(false);
    expect(picker([claude()]).follow).toBe(false);
    expect(picker([claude(), codex], { query: "gpt", bot: { name: "Pepper", selection: sonnet, follows: false } }).follow).toBe(false);
  });

  it("names a model the catalog calls by one bare word with its provider, wherever no heading is beside it", () => {
    expect(modelName(cursor, "auto")).toBe("Cursor Auto");
    expect(modelName(claude(), "sonnet-5")).toBe("Claude Sonnet 5");
    expect(modelName(codex, "gpt-5.6")).toBe("GPT-5.6");
    expect(modelName(pi, "llama")).toBe("Llama 4");
    expect(modelName(undefined, "gone-model")).toBe("gone-model");
    expect(modelName(cursor, "gone-model")).toBe("gone-model");
  });

  it("lists each Antigravity thinking level as its own model, named with the level", () => {
    const variants = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }];
    const gemini = engine("antigravity", "antigravityAgent", "Google Gemini", "subscription", [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", variants },
    ], { capabilities: { modelVariants: true } });
    const built = picker([gemini], { selection: { instanceId: "antigravity", model: "gemini-3.8-flash", variant: "medium" } });
    const found = body(built);
    expect(found.kind === "models" && found.rows.map((row) => [row.label, row.current])).toEqual([["Gemini 3.8 Flash · Low", false], ["Gemini 3.8 Flash · Medium", true]]);
    expect(modelName(gemini, "gemini-3.8-flash")).toBe("Gemini 3.8 Flash");
    expect(modelName(gemini, "gemini-3.8-flash", "gone")).toBe("Gemini 3.8 Flash");
    expect(modelName({ ...gemini, driverKind: "opencodeGo" }, "gemini-3.8-flash", "medium")).toBe("Gemini 3.8 Flash");
    expect(modelName(gemini, "gemini-3.8-flash", "low")).toBe("Gemini 3.8 Flash · Low");
  });

  it("is busy while the picker reads its AIs or one AI's models, and says when there is none", () => {
    expect(picker([claude()]).busy).toBe(false);
    expect(picker([claude()], { loading: true }).busy).toBe(true);
    expect(picker([claude()], { refreshing: "claude" }).busy).toBe(true);
    expect(picker([], { loading: true }).empty).toBe("loading");
    expect(picker([]).empty).toBe("none");
    expect(picker([claude()]).empty).toBeNull();
  });

  it("searches every AI at once, keeps the tabs, and marks the model in use among the hits", () => {
    expect(picker([claude(), codex]).hits).toBeNull();
    const many = engine("router", "openai-compat", "OpenRouter", "api", Array.from({ length: 13 }, (_, index) => ({ id: `model-${index}`, label: `Router ${index}` })));
    const found = picker([claude(), codex, many], { query: " sonnet 5 " });
    expect(found.query).toBe("sonnet 5");
    expect(found.hits?.map((hit) => [hit.instance.instanceId, hit.row.label, hit.row.current])).toEqual([["claude", "Sonnet 5", true]]);
    expect(found.tabs.map((tab) => tab.id)).toEqual(["claude", "codex", "router"]);
    expect(rows(found)).toEqual(everyClaude);
    expect(hits(picker([claude(), codex, many], { query: "5.5" }))).toEqual([["Claude", "Opus 5.5"], ["Claude", "Haiku 5.5"], ["OpenAI", "GPT-5.5"]]);
    expect(picker([claude(), codex, many], { query: "zzz" }).hits).toEqual([]);
  });
});

describe("a model the organization turned off", () => {
  const blockedModels = claudeModels.map((option) => option.id === "opus-5-5" ? { ...option, orgBlocked: true as const } : option);

  it("stays listed, marked, among the others, and is not offered as a starred or recent one", () => {
    const built = picker([claude({}, blockedModels)], { starred: [starKey("claude", "opus-5-5")], recent: [starKey("claude", "opus-5-5")] });
    const found = body(built);
    expect(found.kind === "models" && found.rows.filter((row) => row.blocked).map((row) => row.label)).toEqual(["Opus 5.5"]);
    expect(rows(built)).toEqual(everyClaude);
    expect(built.starred).toEqual([]);
    expect(built.recent).toEqual([]);
  });
});

describe("OpenCode's free models", () => {
  const freeOptions: Option[] = [
    { id: "opencode/beam-free", label: "Zen · Beam Free" },
    { id: "opencode/glm-5.3-flash-free", label: "Zen · Glm 5.3 Flash Free" },
    { id: "opencode/minimax-m3.1-flash-free", label: "Zen · Minimax M3.1 Flash Free" },
    { id: "opencode/longcat-2.5-free", label: "Zen · Longcat 2.5 Free" },
    { id: "opencode/nemotron-3.5-lightning-free", label: "Zen · Nemotron 3.5 Lightning Free" },
    { id: "opencode/claude-opus-5", label: "Zen · Claude Opus 5" },
    { id: "opencode/gpt-6-sol", label: "Zen · GPT 6 Sol" },
  ];
  const fake = { state: "available", version: "1.0.0", authenticated: true, freeFallback: true } as const;
  const free = engine("opencode", "opencodeGo", "OpenCode", "subscription", freeOptions,
    { models: { default: "opencode/beam-free", options: freeOptions }, snapshot: { ...fake } });

  const onFree = (model = "opencode/beam-free") => ({ instanceId: "opencode", model });
  const named = ["Glm 5.3 Flash Free", "Minimax M3.1 Flash Free", "Longcat 2.5 Free", "Nemotron 3.5 Lightning Free"];

  it("goes by Free model on the default it runs now, never the model behind it", () => {
    expect(isAutoFreeModel(free, "opencode/beam-free")).toBe(true);
    expect(modelName(free, "opencode/beam-free")).toBe("Free model");
    expect(providerName(free)).toBe("OpenCode");
    expect(modelName(free, "opencode/glm-5.3-flash-free")).toBe("Glm 5.3 Flash Free");
    expect(modelName({ ...free, models: { default: "opencode/a-free", options: [{ id: "opencode/a-free", label: "A" }, { id: "opencode/plain-free", label: "Plain" }] } }, "opencode/plain-free"))
      .toBe("Plain");
  });

  it("lists Free model first, then its free models by name, never a paid one, whichever is picked", () => {
    for (const selection of [sonnet, onFree(), onFree("opencode/glm-5.3-flash-free")]) {
      const built = picker([claude(), free], { selection });
      expect(built.tabs.map((tab) => tab.accounts[0]!.label)).toEqual(["Claude", "OpenCode"]);
      expect(rows(built, 1)).toEqual(["Free model", ...named]);
    }
    const found = body(picker([claude(), free]), 1);
    expect(found.kind === "models" && found.rows[0]).toMatchObject({ auto: true, option: { id: "opencode/beam-free" } });
  });

  it("answers a search with Free model and the free models by name, never with a paid one or the model behind Free model", () => {
    expect(hits(picker([claude(), free], { query: "free" }))).toEqual([["OpenCode", "Free model"], ...named.map((label) => ["OpenCode", label])]);
    expect(hits(picker([claude(), free], { query: "glm" }))).toEqual([["OpenCode", "Glm 5.3 Flash Free"]]);
    expect(hits(picker([claude(), free], { query: "opus" }))).toEqual([["Claude", "Opus 5.5"], ["Claude", "Opus 5"]]);
    expect(hits(picker([claude(), free], { query: "beam" }))).toEqual([]);
  });

  it("names what answers on the phone's Model row: Free model, never a ChatGPT model with no ChatGPT connected", () => {
    const sol: ModelSelection = { instanceId: "codex", model: "gpt-5.6-sol" };
    const codexSol = { ...codex, models: { default: "gpt-5.6-sol", options: [{ id: "gpt-5.6-sol", label: "GPT-5.6 Sol" }] } };
    expect(answeringModelName([free], onFree())).toBe("Free model");
    expect(answeringModelName([free, { ...codexSol, snapshot: { state: "available", authenticated: false } }], sol)).toBe("GPT-5.6 Sol");
    expect(answeringModelName([free, { ...codexSol, snapshot: { state: "available", authenticated: false, chatgptPlan: true } }], sol)).toBe("Sign-in required");
    expect(answeringModelName([free, { ...codexSol, snapshot: { state: "unavailable", reason: "codex CLI not found" } }], sol)).toBe("Setup required");
    expect(answeringModelName([free], sol)).toBe("Unavailable");
    expect(answeringModelName([free, codexSol], sol)).toBe("GPT-5.6 Sol");
    expect(answeringModelName([], sol)).toBe("");
    expect(answeringModelName([free], { instanceId: "", model: "" })).toBe("");
  });

  it("is the Free model row alone when the catalog marks no free model, as an older CLI does", () => {
    const plain: Option[] = [{ id: "opencode/alpha", label: "Zen · Alpha" }, { id: "opencode/beta", label: "Zen · Beta" }];
    const unmarked = engine("opencode", "opencodeGo", "OpenCode", "subscription", plain,
      { models: { default: "opencode/alpha", options: plain }, snapshot: { ...fake } });
    expect(rows(picker([claude(), unmarked]), 1)).toEqual(["Free model"]);
  });
});

describe("recent models", () => {
  it("lists the last picks newest first, the one in use too, never a starred or a gone one, at most three", () => {
    const recent = [starKey("claude", "sonnet-5"), starKey("codex", "gpt-5.5"), starKey("claude", "opus-5"), starKey("claude", "gone"), starKey("claude", "haiku-5"),
      starKey("claude", "fable-5")];
    const built = picker([claude(), codex], { recent, starred: [starKey("claude", "opus-5")] });
    expect(built.recent.map((entry) => [entry.provider, entry.row.label, entry.row.current])).toEqual([["Claude", "Sonnet 5", true], ["OpenAI", "GPT-5.5", false], ["Claude", "Haiku 5", false]]);
  });

  it("stays out of a search", () => {
    expect(picker([claude(), codex], { recent: [starKey("codex", "gpt-5.5")], query: "gpt" }).recent).toEqual([]);
  });

  it("keeps the newest first and only a few", () => {
    expect(withRecent(withRecent(["a", "b"], "b"), "c")).toEqual(["c", "b", "a"]);
    expect(withRecent(["a", "b", "c", "d", "e", "f"], "g")).toHaveLength(6);
  });
});

describe("starred models", () => {
  const stars = [starKey("codex", "gpt-5.5"), starKey("claude", "opus-5")];

  it("lists them in starred order across AIs, and keeps them marked under their AI", () => {
    const built = picker([claude(), codex], { starred: [...stars, starKey("claude", "gone")] });
    expect(built.starred.map((entry) => [entry.provider, entry.row.label])).toEqual([["OpenAI", "GPT-5.5"], ["Claude", "Opus 5"]]);
    expect(built.starred.every((entry) => entry.row.starred)).toBe(true);
    const found = body(built);
    expect(found.kind === "models" && found.rows.filter((row) => row.starred).map((row) => row.label)).toEqual(["Opus 5"]);
  });

  it("stays out of a search, and is empty with no stars", () => {
    expect(picker([claude()]).starred).toEqual([]);
    expect(picker([claude(), codex], { starred: stars, query: "opus" }).starred).toEqual([]);
  });

  it("toggles in order and reads a damaged value as none", () => {
    expect(toggleStar(toggleStar([], "a"), "b")).toEqual(["a", "b"]);
    expect(toggleStar(["a", "b"], "a")).toEqual(["b"]);
    expect(parseStarred("{oops")).toEqual([]);
    expect(parseStarred('["a",3,"a"]')).toEqual(["a"]);
  });
});

describe("withoutFoundTwins", () => {
  const signedIn = (email?: string) => ({ state: "available" as const, version: "1.0.0", authenticated: true, ...(email ? { account: { email } } : {}) });
  const codexOn = { ...codex, snapshot: signedIn("me@example.com") };
  const plan = engine("chatgpt-plan", "codex", "ChatGPT plan", "subscription", codex.models.options, { found: true, snapshot: signedIn("Me@Example.com") });

  it("lists one ChatGPT subscription once when the app also found its plan sign-in", () => {
    expect(withoutFoundTwins([codexOn, plan], "codex").map((one) => one.instanceId)).toEqual(["codex"]);
  });

  it("keeps a found sign-in on another account, the one in use, and any the person chose", () => {
    const other = { ...plan, snapshot: signedIn("work@example.com") };
    expect(withoutFoundTwins([codexOn, other], "codex").map((one) => one.instanceId)).toEqual(["codex", "chatgpt-plan"]);
    expect(withoutFoundTwins([codexOn, plan], "chatgpt-plan").map((one) => one.instanceId)).toEqual(["codex", "chatgpt-plan"]);
    const chosen = { ...plan, found: undefined };
    expect(withoutFoundTwins([codexOn, chosen], "codex").map((one) => one.instanceId)).toEqual(["codex", "chatgpt-plan"]);
  });

  it("keeps a found sign-in when its listed sibling is signed out", () => {
    const signedOut = { ...codex, snapshot: { state: "available" as const, version: "1.0.0", authenticated: false } };
    expect(withoutFoundTwins([signedOut, plan], "claude").map((one) => one.instanceId)).toEqual(["codex", "chatgpt-plan"]);
  });
});
