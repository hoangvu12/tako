// Native Codex + production adapter, disposable homes, loopback model only.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { messageItem, startFakeResponses } from "./testing/fake-responses.mjs";

const root = mkdtempSync(join(tmpdir(), "tako-native-sandbox-"));
process.env.TAKO_DATA_DIR = join(root, "tako");
mkdirSync(join(root, "tako", "native"), { recursive: true });
console.log(`Evidence: ${root}`);
const { CodexDriver } = await import("../apps/server/drivers/codex.ts");
const { recordEvents } = await import("../apps/server/testing/events.ts");
const { flushNativeLogs } = await import("../apps/server/drivers/native.ts");
const responses = await startFakeResponses((_body, n) => messageItem("Fixture reply.", n));
const { captures } = responses;
const results = [];
let instance;
try {
  for (const network of [true, false]) {
    const home = join(root, `home-${network}`);
    const cwd = join(root, `cwd-${network}`);
    const extra = join(root, `extra-${network}`);
    for (const path of [home, cwd, extra]) mkdirSync(path);
    writeFileSync(join(home, "config.toml"), `model="gpt-5.6-luna"
model_provider="fixture"
approval_policy="on-request"
sandbox_mode="workspace-write"
[windows]
sandbox="unelevated"
[sandbox_workspace_write]
network_access=${network}
writable_roots=[${JSON.stringify(extra.replaceAll("\\", "/"))}]
exclude_tmpdir_env_var=true
exclude_slash_tmp=true
[model_providers.fixture]
name="Fixture"
base_url="${responses.url}"
wire_api="responses"
requires_openai_auth=false
`);
    instance = await CodexDriver.create({ instanceId: "sandbox-fixture", displayName: "Sandbox fixture", enabled: true,
      config: { cli: process.env.PROBE_CODEX ?? "codex", fullAuto: false },
      environment: { HOME: home, USERPROFILE: home, CODEX_HOME: home } });
    const recorder = recordEvents(instance.adapter);
    let cursor;
    for (const mode of ["ask", "auto", "full", "ask", "custom"]) {
      const threadId = `sandbox-${network}-${mode}-${results.length}`;
      const { turnId } = await instance.adapter.sendTurn({ threadId, text: "Reply briefly.", system: "Synthetic permission check.",
        cwd, model: "fixture::gpt-5.6-luna", effort: "low", approvalMode: mode, ...(cursor ? { resumeCursor: cursor } : {}) });
      const done = await recorder.until(event => event.type === "turn.completed" && event.turnId === turnId, 30000);
      assert.equal(done.ok, true, JSON.stringify(recorder.events.filter(event => event.turnId === turnId)));
      cursor = recorder.events.find(event => event.turnId === turnId && event.type === "session.started").sessionId;
      flushNativeLogs();
      const log = readFileSync(join(root, "tako", "native", `${threadId}.ndjson`), "utf8").trim().split("\n").map(JSON.parse);
      const start = log.find(row => row.dir === "out" && ["thread/start", "thread/resume"].includes(row.msg.method));
      const resolved = log.find(row => row.dir === "in" && row.msg.id === start.msg.id).msg.result.sandbox;
      const sent = log.find(row => row.dir === "out" && row.msg.method === "turn/start").msg.params.sandboxPolicy;
      assert.deepEqual(sent, resolved);
      assert.equal(sent.type, mode === "full" ? "dangerFullAccess" : "workspaceWrite");
      if (mode !== "full") {
        assert.equal(sent.networkAccess, network);
        assert.equal(sent.excludeTmpdirEnvVar, true);
        assert.equal(sent.excludeSlashTmp, true);
        assert(sent.writableRoots.some(path => path.replaceAll("\\", "/").toLowerCase() === extra.replaceAll("\\", "/").toLowerCase()));
      }
      results.push({ mode, network, method: start.msg.method, passed: true });
      console.log(JSON.stringify(results.at(-1)));
    }
    await instance.dispose();
    instance = undefined;
  }
  assert.equal(captures.length, 10);
  writeFileSync(join(root, "results.json"), JSON.stringify({ results, requests: captures.length }, null, 2));
  console.log(`Evidence: ${root}`);
} finally {
  await instance?.dispose();
  await responses.close();
}
