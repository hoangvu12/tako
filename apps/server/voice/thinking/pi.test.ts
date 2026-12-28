import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import type { TextGenerationUsage } from "../../contracts.ts";
import { CustomAcpDriver } from "../../drivers/acp/custom.ts";
import { MuseCodeDriver } from "../../drivers/muse-code.ts";
import { PiDriver } from "../../drivers/pi.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { serveSessionRoutes } from "../../testing/session-routes.ts";
import { firstWordsAfterMs, hearOn, isAlive, talkOverOn } from "../../testing/thinker-line.ts";
import { callTools } from "../job-tools.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";
import type { ThinkerLine } from "./contract.ts";
import { engineThinker } from "./engine-session.ts";

const FAKE_PI = fileURLToPath(new URL("../../testing/fake-pi-cli.ts", import.meta.url));
const CALL_TOOLS = callTools(CALL_LOOK_UPS);
const OPEN = { instructions: "You are on a call. Be brief.", tools: CALL_TOOLS };
const never = () => new AbortController().signal;

interface Heard { pid: number; prompt?: string; offered?: string[]; stopped?: string; ran?: string; refused?: string }

let home: string;
let line: ThinkerLine | undefined;
let used: TextGenerationUsage[];
let closeRoutes: () => Promise<void>;

beforeAll(async () => {
  chmodSync(FAKE_PI, 0o755);
  closeRoutes = await serveSessionRoutes();
});
afterAll(() => closeRoutes());
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "tako-pi-call-")); used = []; });
afterEach(async () => {
  await line?.close();
  line = undefined;
  await removeTempDir(home);
});

const engine = (driver = PiDriver as Parameters<typeof engineThinker>[0]["driver"], environment: Record<string, string> = {}) => engineThinker({
  driver, model: "openai/gpt-4o", used: (usage) => used.push(usage),
  input: { instanceId: "engine", displayName: "Engine", enabled: true, config: { ...driver.defaultConfig(), cli: FAKE_PI }, environment: { FAKE_PI_CALL_DIR: home, FAKE_PI_MODE: "call", FAKE_PI_DUMP: join(home, "pi.jsonl"), ...environment } },
});
const open = async (environment: Record<string, string> = {}) => { line = await engine(PiDriver, environment).open(OPEN, never()); };
const heard = () => readFileSync(join(home, "heard.jsonl"), "utf8").split("\n").filter(Boolean).map((row) => JSON.parse(row) as Heard);
const prompts = () => heard().flatMap(({ prompt }) => prompt ?? []);
const processes = () => [...new Set(heard().map(({ pid }) => pid))];
const put = (name: string, content = "") => writeFileSync(join(home, name), content);
const take = (name: string) => rmSync(join(home, name));
const launches = () => readFileSync(join(home, "pi.jsonl"), "utf8").split("\n").filter(Boolean).map((row) => JSON.parse(row) as { argv?: string[]; systemPrompt?: string | null });
const abortedAtOnce = async (said: string) => {
  const stop = new AbortController(), reply = line!.reply(said, () => {}, stop.signal);
  setTimeout(() => stop.abort(), 50);
  await expect(reply).rejects.toMatchObject({ name: "AbortError" });
};

describe("Pi, on a call", () => {
  it("calls the call's function itself, knows its answer on the next question, and starts to answer within 150 ms", async () => {
    await open();
    put("uses.json", JSON.stringify([{ name: "delegate", args: { request: "Find the boat times" } }]));
    expect(await hearOn(line!, "When is the boat?", "Started.")).toEqual({ text: 'Let me see: I know "Started.".', calls: [{ name: "delegate", args: { request: "Find the boat times" } }] });
    take("uses.json");
    expect(await hearOn(line!, "And now?")).toEqual({ text: 'Let me see: I know "Started.".', calls: [] });
    expect(await firstWordsAfterMs(line!, "And then?")).toBeLessThan(150);
    expect(processes()).toHaveLength(1);
    expect(used).toHaveLength(4);
  }, 60_000);

  it("is offered the call's functions and nothing else, and can't run one of its own", async () => {
    await open();
    put("uses.json", JSON.stringify([{ name: "read", args: { path: "/etc/hosts" } }, { name: "bash", args: { command: "ls" } }, { name: "end_call" }]));
    expect((await hearOn(line!, "Hang up.")).calls).toEqual([{ name: "end_call", args: {} }]);
    expect(heard().findLast(({ offered }) => offered)!.offered).toHaveLength(CALL_TOOLS.length);
    expect(heard().flatMap(({ refused }) => refused ?? [])).toEqual(["read", "bash"]);
    expect(heard().flatMap(({ ran }) => ran ?? [])).toEqual(["keep_quiet", "end_call"]);
  }, 60_000);

  it("is refused before the call when the model never calls a function", async () => {
    put("never-calls");
    await expect(open()).rejects.toThrow("could not hand over work or hang up");
    expect(processes().filter(isAlive)).toEqual([]);
  }, 60_000);

  it("is refused before the call when Pi takes another model than the picked one", async () => {
    await expect(open({ FAKE_PI_SET_MODEL_REPORTS: "openai/gpt-4o-mini" })).rejects.toThrow("Pi selected openai/gpt-4o-mini, not openai/gpt-4o");
    expect(existsSync(join(home, "heard.jsonl"))).toBe(false);
  }, 60_000);

  it("keeps no history of the call", async () => {
    await open();
    expect(launches().findLast(({ argv }) => argv?.includes("-e"))!.argv).toContain("--no-session");
  }, 60_000);

  it("starts from the call's own text, without the person's own instructions, skills and prompts, which another chat keeps", async () => {
    const input = { instanceId: "chat", displayName: "Chat", enabled: true, config: { ...PiDriver.defaultConfig(), cli: FAKE_PI }, environment: { FAKE_PI_DUMP: join(home, "pi.jsonl") } };
    const chat = await PiDriver.create(input), events = recordEvents(chat.adapter);
    await chat.adapter.sendTurn({ threadId: "chat", text: "Hi.", cwd: home, system: "You are Ada.", model: "openai/gpt-4o" });
    await events.until(({ type }) => type === "turn.completed");
    await chat.dispose();
    const theirs = launches().findLast(({ argv }) => argv?.includes("-e"))!;
    for (const flag of ["--no-context-files", "--system-prompt", "--append-system-prompt"]) expect(theirs.argv).not.toContain(flag);
    await open();
    const { argv, systemPrompt } = launches().findLast(({ argv }) => argv?.includes("-e"))!;
    expect(argv).toEqual(expect.arrayContaining(["--no-context-files", "--no-skills", "--no-prompt-templates"]));
    expect(argv![argv!.indexOf("--append-system-prompt") + 1]).toBe("");
    expect(systemPrompt).toBe(OPEN.instructions);
  }, 60_000);

  it("stops when talked over and answers the next question on the same process", async () => {
    await open();
    put("hold");
    const { said, answer } = await talkOverOn(line!, "Tell me a lot.", ({ type }) => type === "text", "Are you there?", async () => {
      await expect.poll(() => heard().some(({ stopped }) => stopped === "Tell me a lot.")).toBe(true);
      take("hold");
    });
    expect({ said, answer: answer.text }).toEqual({ said: "Let me see: ", answer: "Let me see: answer 3" });
    expect(processes()).toHaveLength(1);
  }, 60_000);

  it("answers the next question on a new process when it ignores the stop, and leaves neither behind", async () => {
    await open();
    put("hold");
    put("ignores-stop");
    const { answer } = await talkOverOn(line!, "Tell me a lot.", ({ type }) => type === "text", "Are you there?", async () => {
      await expect.poll(() => heard().some(({ stopped }) => stopped === "Tell me a lot.")).toBe(true);
      await expect.poll(() => processes().filter(isAlive), { timeout: 10_000 }).toEqual([]);
      take("hold");
    });
    expect(answer.text).toBe("Let me see: answer 1");
    expect(processes()).toHaveLength(2);
    await line!.close();
    expect(processes().filter(isAlive)).toEqual([]);
  }, 60_000);

  it("remembers what was said in a reply stopped before Pi took it", async () => {
    await open();
    put("mute");
    await abortedAtOnce("The one to Oslo.");
    setTimeout(() => take("mute"), 300);
    expect((await hearOn(line!, "On Friday.")).text).toMatch(/^Let me see: answer/);
    expect(prompts().join("\n")).toContain("The one to Oslo.");
    expect(prompts().at(-1)).toContain("On Friday.");
    expect(processes()).toHaveLength(1);
  }, 60_000);

  it("brings those words to a new process when Pi stays busy for longer than a stop may take", async () => {
    await open();
    put("mute");
    await abortedAtOnce("The one to Oslo.");
    setTimeout(() => take("mute"), 2_500);
    await hearOn(line!, "On Friday.");
    expect(prompts().at(-1)).toContain("The one to Oslo.\nOn Friday.");
  }, 60_000);

  it("gives up on a Pi that never says it is free, and brings the words to the next one", async () => {
    await open();
    put("mute");
    const asked = performance.now();
    await expect(line!.reply("The one to Oslo.", () => {}, never())).rejects.toThrow("get_state timed out");
    expect(performance.now() - asked).toBeLessThan(6_000);
    take("mute");
    await hearOn(line!, "On Friday.");
    expect(prompts().at(-1)).toContain("The one to Oslo.\nOn Friday.");
  }, 60_000);

  it("ends the running reply, and its process is gone when the call is hung up", async () => {
    await open();
    put("hold");
    let ended: Promise<void> | undefined;
    await new Promise<void>((firstWords) => {
      ended = expect(line!.reply("Tell me a lot.", ({ type }) => { if (type === "text") firstWords(); }, never())).rejects.toThrow("The call ended.");
    });
    await line!.close();
    await ended;
    expect(processes().filter(isAlive)).toEqual([]);
  }, 60_000);

  it("ends at once, with its process, when the call is hung up before Pi opened a session", async () => {
    put("never-opens");
    const hangUp = new AbortController(), opening = engine().open(OPEN, hangUp.signal);
    const refused = expect(opening).rejects.toMatchObject({ name: "AbortError" });
    await expect.poll(() => existsSync(join(home, "heard.jsonl")) && processes().filter(isAlive).length, { timeout: 10_000 }).toBe(1);
    const hungUp = performance.now();
    hangUp.abort();
    await refused;
    expect(performance.now() - hungUp).toBeLessThan(5_000);
    expect(processes().filter(isAlive)).toEqual([]);
  }, 60_000);

  it("is given up on when it never opens a session, and leaves no process", async () => {
    put("never-opens");
    await expect(open()).rejects.toThrow("Pi opened no session for the call.");
    expect(processes().filter(isAlive)).toEqual([]);
  }, 60_000);

  it("runs none of the extensions the person added to Pi", async () => {
    put("persons-extension");
    await open();
    expect((await hearOn(line!, "Are you there?")).text).toBe("Let me see: answer 2");
    expect(existsSync(join(home, "persons-extension-ran"))).toBe(false);
  }, 60_000);
});

it.each([CustomAcpDriver, MuseCodeDriver])("starts no program that Tako can't keep to the call's functions: $driverKind", async (driver) => {
  await expect(engine(driver).open(OPEN, never())).rejects.toThrow("can't think on a call yet");
  expect(existsSync(join(home, "pi.jsonl"))).toBe(false);
});
