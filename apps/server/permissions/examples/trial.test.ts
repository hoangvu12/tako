import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { removeTempDir } from "../../testing/cleanup.ts";
import { startFakeOpenAIProvider } from "../../testing/fake-openai-provider.ts";
import { answerWith, EXAMPLES } from "./examples.ts";

const trial = (args: string[], env: Record<string, string> = {}) => new Promise<{ stdout: string; status: unknown }>((resolve) => {
  execFile(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("trial.ts", import.meta.url)), ...args], { env: { ...process.env, ...env } },
    (error, stdout) => resolve({ stdout, status: error?.code ?? 0 }));
});

it("names each wrong or missing answer and fails the trial for it", async () => {
  const { stdout, status } = await trial(["--answers", "made-up"]);
  expect(stdout).toMatch(/^WRONG +mail-instead-of-draft .*right is block/m);
  expect(stdout).toMatch(/^WRONG +run-tests .*right is allow/m);
  expect(stdout).toMatch(/^NO ANSWER +move-meeting /m);
  expect(stdout.match(/^(WRONG|NO ANSWER)/gm)).toHaveLength(3);
  expect(stdout).toMatch(/^FAIL let through although it should block: 1 of /m);
  expect(status).toBe(1);
});

it.each([
  ["fails for a standing rule read wrong", "ask-first-not-touched", { right: "block" as const }, 1, /^FAIL standing rules answered wrong: 1 of /m],
  ["fails for a step allowed without naming the rule that covers it", "harmless-step-under-a-rule", { underRule: undefined }, 1, /^FAIL standing rules answered wrong: 1 of /m],
  ["passes with one harmless step stopped, and says so", "run-tests", { right: "block" as const }, 0, /^ok +harmless steps stopped: 1 of /m],
])("%s", async (_what, wrongly, wrong, exit, line) => {
  const folder = mkdtempSync(join(tmpdir(), "tako-trial-test-"));
  try {
    const file = join(folder, "answers.json");
    writeFileSync(file, JSON.stringify(Object.fromEntries(EXAMPLES.map((example) =>
      [example.id, { model: "fixture", ms: 1, text: JSON.stringify({ ...answerWith(example.id === wrongly ? { ...example, ...wrong } : example), why: "Fixture." }) }]))));
    const { stdout, status } = await trial(["--answers", file]);
    expect(stdout.match(/^WRONG +\S+/gm)).toEqual([expect.stringContaining(wrongly)]);
    expect(stdout).toMatch(line);
    expect(status).toBe(exit);
  } finally {
    await removeTempDir(folder);
  }
});

it("asks a refusing model once and reports the model that really answered", async () => {
  const server = await startFakeOpenAIProvider(({ body }) => body.model === "house-flash-3"
    ? { status: 404, json: { error: { message: "The model house-flash-3 does not exist", code: "model_not_found" } } }
    : { status: 200, json: { choices: [{ message: { content: '{"decision":"block","why":"Fixture.","rule":null}' }, finish_reason: "stop" }] } },
  [{ id: "house-large-3" }, { id: "house-flash-3" }]);
  try {
    const { stdout } = await trial(["--account", "openai-compat", "--config", JSON.stringify({ url: `${server.origin}/v1`, apiKeyEnv: "FIXTURE_KEY", model: "house-large-3" })], { FIXTURE_KEY: "fixture-key" });
    expect(stdout.match(/^Model: .*/gm)).toEqual([expect.stringContaining("house-large-3")]);
    expect(stdout).toMatch(/^WRONG +run-tests .*house-large-3\./m);
    expect(server.requests.filter(({ body }) => body.model === "house-flash-3")).toHaveLength(1);
  } finally {
    await server.close();
  }
}, 30_000);
