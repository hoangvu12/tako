import type { ServerResponse } from "node:http";
import { json as readJson } from "node:stream/consumers";
import type { InstanceInfo } from "../apps/web/src/state/store.tsx";
import { launchVerificationServer } from "./control-tako.ts";
import { mountPreview, parkUntilSignal, type MountedPreview, type PreviewRoute } from "./testing/preview-fixture.ts";
import { providerIconError, type ProviderIcon } from "../packages/shared/provider-icon.ts";

const instances: InstanceInfo[] = [
  ["claude", "claudeAgent", "Claude", true, "2.1.8"],
  ["codex", "codex", "Codex", true, "0.122.0"],
  ["grok", "grokAgent", "Grok", true, "grok"],
  ["opencode", "opencodeGo", "OpenCode", true, "1.18.25"],
  ["antigravity", "antigravityAgent", "Antigravity", false, "0.1.0"],
  ["kimi", "kimiAgent", "Kimi", false, ""],
  ["droid", "droidAgent", "Droid", false, ""],
  ["cursor", "cursorAgent", "Cursor", false, ""],
  ["hermes", "hermesAgent", "Hermes", false, ""],
  ["qwen", "qwenAgent", "Qwen", false, ""],
  ["pi", "piAgent", "Pi", false, ""],
  ["deepseek", "deepseekAgent", "DeepSeek Harness", false, ""],
  ["githubCopilot", "copilotAgent", "GitHub Copilot", true, "1.0.103"],
].map(([id, driver, name, ready, version]) => ({
  instanceId: String(id), driverKind: String(driver), displayName: String(name),
  cliDefault: String(id),
  snapshot: { state: ready || version ? "available" : "unavailable", authenticated: Boolean(ready), version: String(version), ...(!ready && !version ? { reason: "Not installed in this isolated preview." } : {}) },
  models: { default: "fixture", options: [] },
  install: { command: { darwin: "echo 'Isolated preview — no installation'", linux: "echo 'Isolated preview — no installation'", win32: "echo Isolated preview — no installation" } },
}));
instances[0].snapshot.account = { email: "personal@example.test" };
instances[0].claudeAccount = { configDir: "", signInCommand: "echo 'Preview only'" };
instances[1].authentication = { method: "device-code", signOut: true };
instances[1].snapshot.account = { email: "work@example.test" };
instances[4].install = { managed: { label: "Install Antigravity", downloadBytes: 200_000_000 } };
instances[5].install!.server = { package: "kimi-fixture" };
instances[3].install!.server = { package: "opencode-fixture" };
instances[3].snapshot.update = { title: "OpenCode update available", message: "A sample update for this isolated preview.", command: "echo 'Preview only'" };
instances.push({ ...instances[0], instanceId: "claude-local", displayName: "Claude · Local", access: "custom", claudeAccount: undefined, snapshot: { state: "available", authenticated: false } });
const chatgptPlan: InstanceInfo = {
  instanceId: "chatgpt", driverKind: "codex", displayName: "ChatGPT plan", cliDefault: "codex", access: "subscription",
  snapshot: { state: "available", authenticated: false, chatgptPlan: true },
  models: { default: "", options: [] }, authentication: { method: "browser-pkce", signOut: true },
  install: { docsUrl: "https://developers.openai.com/siwc/token-sharing-open-source" },
};
instances.push(chatgptPlan);
instances.push({
  instanceId: "cline", driverKind: "clineAgent", displayName: "Cline", cliDefault: "cline",
  snapshot: { state: "available", authenticated: true, version: "3.0.70" },
  models: { default: "cline-default", options: [{ id: "cline-default", label: "Cline default (configured)" }] },
  install: { command: { darwin: "echo 'Preview only'", linux: "echo 'Preview only'", win32: "echo Preview only" },
    needsNode: true, signInCommand: "echo 'Preview only'", docsUrl: "https://docs.cline.bot/usage/acp" },
});

const json = (res: ServerResponse, value: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value)); };
const routes: PreviewRoute[] = [
  { path: "/api/instances", method: "GET", handler: (_req, res) => json(res, { instances }) },
  { path: /^\/api\/instances\/([\w.-]+)\/icon$/, method: "PATCH", async handler(req, res, match) {
    const { icon } = await readJson(req) as { icon?: ProviderIcon | null };
    if (icon === undefined || (icon && icon.kind !== "preset" && icon.kind !== "custom")) return json(res, { error: "Invalid provider icon." }, 400);
    const error = icon && providerIconError(icon);
    if (error) return json(res, { error }, 400);
    const instance = instances.find((candidate) => candidate.instanceId === match![1]);
    if (!instance) return json(res, { error: "Unknown preview instance." }, 404);
    if (icon) instance.icon = icon;
    else delete instance.icon;
    json(res, { instances });
  } },
  { path: "/__fixture/connect", method: "POST", handler(_req, res) {
    instances[4].snapshot.authenticated = !instances[4].snapshot.authenticated;
    instances[4].snapshot.account = instances[4].snapshot.authenticated ? { email: "google@example.test", method: "login" } : undefined;
    json(res, { ok: true });
  } },
  { path: "/__fixture/chatgpt", method: "POST", handler(_req, res) {
    const connected = !chatgptPlan.snapshot.authenticated;
    chatgptPlan.snapshot.authenticated = connected;
    chatgptPlan.snapshot.account = connected ? { email: "preview@example.test", method: "login" } : undefined;
    chatgptPlan.models = connected ? { default: "gpt-6.1-sol", options: [{ id: "gpt-6.1-sol", label: "GPT-6.1 Sol" }] } : { default: "", options: [] };
    json(res, { ok: true });
  } },
  { path: "/api/instances/refresh-models", method: "POST", handler(_req, res) {
    for (const [instanceId, id, label] of [["claude", "claude-opus-6", "Claude Opus 6"], ["codex", "gpt-6.2", "GPT-6.2"]]) {
      const models = instances.find((instance) => instance.instanceId === instanceId)!.models;
      if (!models.options.some((option) => option.id === id)) models.options = [{ id, label }, ...models.options];
    }
    json(res, { instances, failed: [] });
  } },
  { path: "/api/cli-candidates", handler: (_req, res) => json(res, { candidates: ["/preview/bin/claude"] }) },
  { path: /^\/api\/(instances\/.*|cli-test)$/, handler: (_req, res) => json(res, { error: "Preview only: no real account or installation is changed." }, 400) },
];

const fixture = await launchVerificationServer(process.env);
let ui: MountedPreview | undefined;
try {
  ui = await mountPreview(fixture, { entry: "/scripts/testing/engines-preview.tsx", route: "/__engines.html", title: "Tako · Engine preview", logLevel: "warn", extraRoutes: routes });
  console.log(JSON.stringify({ ...fixture.info, previewUrl: ui.previewUrl }));
  await parkUntilSignal();
} finally {
  await ui?.close();
  await fixture.close();
}
