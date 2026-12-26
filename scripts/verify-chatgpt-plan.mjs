import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCodexAppServer } from "./testing/codex-app-server.mjs";
import { messageItem, startFakeResponses } from "./testing/fake-responses.mjs";

const root = mkdtempSync(join(tmpdir(), "tako-chatgpt-plan-"));
process.env.TAKO_DATA_DIR = join(root, "tako");
const { chatgptPlanCodexArgs } = await import("../apps/server/drivers/codex-launch-args.ts");
const home = join(root, "home");
const cwd = join(root, "workspace");
mkdirSync(home); mkdirSync(cwd);
const token = "synthetic-chatgpt-plan-token";
const responses = await startFakeResponses((_body, n) => messageItem("Synthetic plan reply.", n), {
  isTurn: (req) => req.url === "/v1/responses",
  answerOther: (res) => res.writeHead(404).end(),
});
const { captures } = responses;
let child, codex;
let stderr = "";
const start = () => startCodexAppServer({
  args: [...chatgptPlanCodexArgs(), "-c", `model_providers.openai_chatgpt_plan.base_url=${JSON.stringify(responses.url)}`],
  env: { HOME: home, CODEX_HOME: home, TAKO_CHATGPT_TOKEN: token },
  clientInfo: { name: "tako", title: "Tako", version: "fixture" },
  onSpawn: (started) => { child = started; },
  onStderr: (chunk) => { stderr = (stderr + chunk).slice(-8000); },
});
async function turn(threadId) {
  await codex.rpc("turn/start", { threadId, input: [{ type: "text", text: "Reply with the fixture greeting." }] });
  assert.equal((await codex.takeNextEvent("turn/completed")).params.turn.status, "completed");
}
const timeout = setTimeout(() => { child?.kill("SIGKILL"); console.error("Native plan fixture timed out", root, stderr); process.exitCode = 1; void responses.close(); }, 45_000);
try {
  codex = await start();
  const selection = { model: "gpt-6.1-sol", modelProvider: "openai_chatgpt_plan", cwd, approvalPolicy: "never", sandbox: "read-only" };
  const created = await codex.rpc("thread/start", selection);
  await turn(created.thread.id);
  await codex.stop();
  codex = await start();
  const resumed = await codex.rpc("thread/resume", { ...selection, threadId: created.thread.id });
  assert.equal(resumed.thread.id, created.thread.id);
  await turn(resumed.thread.id);
  assert.equal(captures.length, 2);
  for (const { body, authorization } of captures) {
    assert.equal(authorization, `Bearer ${token}`);
    assert.equal(body.model, "gpt-6.1-sol");
    assert.equal(body.stream, true);
    assert.equal(body.store, false);
    assert.ok(Array.isArray(body.input));
    for (const key of ["previous_response_id", "background", "conversation", "max_output_tokens", "temperature", "metadata"]) assert.equal(body[key], undefined, key);
    assert.ok(!(body.tools ?? []).some(tool => tool.type === "tool_search"));
  }
  console.log(JSON.stringify({ ok: true, root, turns: captures.length, model: "gpt-6.1-sol", resumed: true, store: false, stream: true }));
} finally {
  clearTimeout(timeout);
  await codex?.stop();
  await responses.close();
}
