import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../../config.ts";
import type { ModelCatalog, ProviderInstance } from "../../contracts.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { createAcpDriver } from "./core.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
const STEPS = Array.from({ length: 5 }, (_, at) => `<step ${at}>`);

let scratch: string;
let instance: ProviderInstance | undefined;

beforeEach(() => {
  chmodSync(FAKE_CLI, 0o755);
  scratch = mkdtempSync(join(tmpdir(), "tako-step-check-"));
  writeFileSync(join(scratch, "routes.json"), JSON.stringify(Object.fromEntries(STEPS.map((step) => [step, `verdict on ${step}`]))));
});

afterEach(async () => {
  await instance?.dispose();
  instance = undefined;
  await removeTempDir(scratch);
});

async function engine(environment: Record<string, string> = {}, resolveModels?: () => Promise<ModelCatalog>): Promise<ProviderInstance> {
  const driver = createAcpDriver({
    driverKind: "stepCheckTest", displayName: "Step Check Test", models: { default: "m-one", options: [{ id: "m-one", label: "One" }] },
    defaultCli: FAKE_CLI, nativeSource: "step-check-test.acp", loginNote: "sign in", spawnArgs: () => [], shareProcess: true,
    pickAuthMethod: () => null, authFailure: "continue", isAuthenticated: () => true, resolveModels,
  });
  instance = await driver.create({
    instanceId: "step-check-test", displayName: "Step Check Test", enabled: true, config: { cli: FAKE_CLI, fullAuto: true },
    environment: { FAKE_ACP_TEXT_ROUTES: join(scratch, "routes.json"), FAKE_ACP_RPC_APPEND_FILE: join(scratch, "calls.jsonl"), FAKE_ACP_SESSION_CLOSE: "1", ...environment },
  });
  return instance;
}

const check = (on: ProviderInstance, question: string, options: { signal?: AbortSignal; timeoutMs?: number } = {}) =>
  on.reviewPermission!({ instructions: "Review the step.", question }, { model: "m-one", ...options });
const calls = (): { pid: number; method: string }[] => existsSync(join(scratch, "calls.jsonl"))
  ? readFileSync(join(scratch, "calls.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
const programs = () => [...new Set(calls().map(({ pid }) => pid))];
const runs = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

it("answers checks one after the other and five at once from one program, each with its own answer, and ends it with the account", async () => {
  const on = await engine();
  for (const step of STEPS) await expect(check(on, step)).resolves.toBe(`verdict on ${step}`);
  await expect(Promise.all(STEPS.map((step) => check(on, step)))).resolves.toEqual(STEPS.map((step) => `verdict on ${step}`));
  await expect.poll(() => calls().filter(({ method }) => method === "session/close").length, { timeout: 10_000 }).toBe(10);
  const [program, ...others] = programs();
  expect(others).toEqual([]);
  expect(runs(program!)).toBe(true);
  await on.dispose();
  expect(runs(program!)).toBe(false);
});

it("ends the program when a check is given up while the AI thinks, and checks the next step in a new one", async () => {
  const on = await engine({ FAKE_ACP_HANG_ON: "<never>" });
  const giveUp = new AbortController();
  const given = check(on, "<never>", { signal: giveUp.signal });
  await expect.poll(() => calls().some(({ method }) => method === "session/prompt"), { timeout: 10_000 }).toBe(true);
  giveUp.abort();
  await expect(given).rejects.toThrow(/aborted/);
  const [program] = programs();
  expect(runs(program!)).toBe(false);
  await expect(check(on, STEPS[0]!)).resolves.toBe(`verdict on ${STEPS[0]}`);
  expect(programs()).toHaveLength(2);
});

it("lets a check that runs beside a given-up one finish, then ends the program", async () => {
  const on = await engine({ FAKE_ACP_HANG_ON: "<never>", FAKE_ACP_IGNORE_CANCEL: "1" });
  await check(on, STEPS[0]!);
  const [program] = programs();
  const giveUp = new AbortController(), other = new AbortController();
  const given = check(on, "<never>", { signal: giveUp.signal }), beside = check(on, "<never> beside", { signal: other.signal });
  const asked = () => calls().filter(({ method }) => method === "session/prompt").length;
  await expect.poll(asked, { timeout: 10_000 }).toBe(3);
  giveUp.abort();
  await expect(given).rejects.toThrow(/aborted/);
  expect(runs(program!)).toBe(true);
  await expect(check(on, STEPS[1]!)).resolves.toBe(`verdict on ${STEPS[1]}`);
  expect(programs()).toHaveLength(2);
  other.abort();
  await expect(beside).rejects.toThrow(/aborted/);
  expect(runs(program!)).toBe(false);
});

it("goes on with the program a given-up check was still starting", async () => {
  const on = await engine({ FAKE_ACP_SESSION_NEW_MS: "3000" });
  const giveUp = new AbortController();
  const given = check(on, STEPS[0]!, { signal: giveUp.signal });
  await expect.poll(() => calls().some(({ method }) => method === "initialize"), { timeout: 10_000 }).toBe(true);
  giveUp.abort();
  await expect(given).rejects.toThrow(/aborted/);
  await expect(check(on, STEPS[1]!)).resolves.toBe(`verdict on ${STEPS[1]}`);
  expect(programs()).toHaveLength(1);
});

it("gets the program ready ahead of the first check without asking the AI anything, once however often it is told", async () => {
  const on = await engine();
  const count = (wanted: string) => calls().filter(({ method }) => method === wanted).length;
  on.prepareReview!("m-one");
  await expect.poll(() => count("session/close"), { timeout: 10_000 }).toBe(1);
  on.prepareReview!("m-one");
  await expect(check(on, STEPS[0]!)).resolves.toBe(`verdict on ${STEPS[0]}`);
  expect(programs()).toHaveLength(1);
  expect(count("session/new")).toBe(2);
  expect(count("session/prompt")).toBe(1);
});

it("answers a check while the model list is still being read after a start", async () => {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, "bots.json"), JSON.stringify([{ id: "saved-bot" }]));
  let listed!: (catalog: ModelCatalog) => void;
  try {
    const on = await engine({}, () => new Promise((resolve) => { listed = resolve; }));
    await expect(check(on, STEPS[0]!, { timeoutMs: 10_000 })).resolves.toBe(`verdict on ${STEPS[0]}`);
  } finally {
    listed?.({ default: "m-one", options: [{ id: "m-one", label: "One" }] });
    rmSync(join(DATA_DIR, "bots.json"), { force: true });
  }
});
