import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { ToolResult } from "../../apps/server/computers/code-mode/script-tool.ts";
import { openDesktopSession, type DesktopSession } from "../../apps/server/computers/device-control/desktop-session.ts";
import { programCall, type DesktopTool } from "../../apps/server/computers/device-control/desktop-tools.ts";
import { screenshotInWindowXy } from "../../apps/server/computers/device-control/window-photo.ts";
import { CONTROL_TOOL, type Step } from "../../apps/server/control/control-tool.ts";
import { createControlTools, type ControlTurn } from "../../apps/server/control/control-tools.ts";
import { createJobStore } from "../../apps/server/control/jobs/job-store.ts";
import { createKnownJobs } from "../../apps/server/control/jobs/known-jobs.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";

const program = process.env.TAKO_AGENT_DESKTOP_PATH;
const run = program && process.platform === "win32" ? it : it.skip;
const GAME_HOUSE = fileURLToPath(new URL("./game-house.ps1", import.meta.url));

describe("the one tool on programs, on the real desktop", () => {
  let house: ChildProcess | undefined, desktop: DesktopSession, home = "";
  const state = () => JSON.parse(readFileSync(join(home, "state.json"), "utf8").replace(/^\uFEFF/u, "")) as { account: string; played: string[][]; asked: string[]; passwords: string[]; shared: string[] };
  let request = { id: "r1", text: "" };
  const jobs = createKnownJobs(createJobStore(() => join(home, "bot")), () => undefined);
  const tools = createControlTools<ControlTurn>({
    isOn: () => true, isWithoutAi: () => false, goToOneOf() {}, hasBrowser: () => false, jobs, request: () => request, place: () => ({ computerId: "studio", computerName: "Studio PC", system: process.platform }), told() {},
    browser: async () => { throw new Error("there is no browser here"); },
    computer: async (_turn, name, args, signal) => {
      const call = programCall(name as DesktopTool, args);
      if ("refused" in call) return { content: [{ type: "text", text: call.refused }], isError: true };
      const answer = await desktop.call(call, signal);
      if (args.command !== "screenshot" || answer.isError) return answer as ToolResult;
      return await screenshotInWindowXy(answer, await desktop.call({ name: "desktop_list_windows", arguments: {}, headed: false }, signal), args.window_id) as ToolResult;
    },
  });
  const control = (window: string, ...steps: Step[]) => give({ window, steps });
  const give = async (asked: Record<string, unknown>) => {
    const { content, isError = false } = await tools.call({ botId: "bot", threadId: home, generation: "g1" }, CONTROL_TOOL, asked, new AbortController().signal);
    return { said: content.map((part) => part.type === "text" ? part.text : "").join("\n"), isError, hasPicture: content.some((part) => part.type === "image") };
  };
  const press = (name: string): Step => ({ do: "press", name });

  async function openHouse(change = ""): Promise<Step> {
    house = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", GAME_HOUSE, "-out", join(home, "state.json"), "-change", change], { stdio: ["ignore", "inherit", "inherit"] });
    await expect.poll(() => existsSync(join(home, "state.json")), { timeout: 30_000 }).toBe(true);
    const { said } = await control("Game house", { do: "read" });
    const face = change === "swap" ? /^(\d+) .*no name, beside ".*left of (?:Kestrel|Marlin 2)/mu : /^(\d+) .*no name, beside "right of (?:Kestrel|Marlin 2)/mu, number = Number(face.exec(said)?.[1]);
    expect(number, said).toBeGreaterThan(0);
    return { do: "press", number };
  }

  beforeEach(() => {
    if (!program) return;
    home = mkdtempSync(join(tmpdir(), "tako-programs-"));
    desktop = openDesktopSession({ command: program, args: [], env: process.env, realMouse: "asked", sessionName: "tako-control-test", forget() {} });
  });
  afterEach(async () => {
    if (!program) return;
    house?.kill();
    house = undefined;
    await desktop.close();
    await removeTempDir(home);
  });

  for (const change of ["", "swap", "order"]) run(`starts the game with the account it was told${change && ` (${change})`}`, async () => {
    const face = await openHouse(change), { said, isError } = await control("Game house", face, press("Switch account"), press("Marlin 2"), press("Star Harbor"), press("Play"));
    expect(isError, said).toBe(false);
    expect(state().played, said).toEqual([["Star Harbor", "Marlin 2"]]);
  }, 90_000);

  for (const [change, account, game, played] of [["", "Osprey", "Comet Run", true], ["swap", "Marlin 2", "Star Harbor", true], ["signed-in", "Marlin 2", "Star Harbor", true], ["order", "Marlin 2", "Star Harbor", true], ["locked", "Marlin 2", "Star Harbor", false], ["start", "Marlin 2", "Star Harbor", false], ["question", "Marlin 2", "Star Harbor", false]] as const)
    run(`does a job it learned, or stops where something is not as it was (${change || "another account and game"})`, async () => {
      const face = await openHouse();
      request = { id: "first", text: "Start Star Harbor with the account Marlin 2" };
      const learned = await give({ window: "Game house", steps: [face, press("Switch account"), press("Marlin 2"), press("Star Harbor"), press("Play")], learn: { title: "Start a game", lists: 1, changes: { account: "Marlin 2", game: "Star Harbor" } } });
      expect(learned.said).toContain('Saved as the job "start-a-game"');
      expect(jobs.view("bot", "start-a-game")!.ways[0]!.steps[1]!.nameless).toEqual({ at: expect.stringMatching(/^top-/), rightOf: expect.anything() });
      house!.kill();
      await expect.poll(() => house!.exitCode ?? house!.signalCode).not.toBeNull();
      rmSync(join(home, "state.json"));
      await openHouse(change);
      request = { id: "second", text: "" };
      const began = Date.now(), { said } = await give({ job: { name: "start-a-game", fill: { account, game } } });
      console.log(`the saved job took ${Date.now() - began} ms (${change || "another account and game"})`);
      expect(state().played, said).toEqual(played ? [[game, account]] : []);
      expect(state().passwords).toEqual([]);
      if (played) expect(said).not.toContain("The job stopped"); else expect(said).toContain("The job stopped");
    }, 120_000);

  run("types no password it was not given, and says what is asked", async () => {
    const face = await openHouse("locked"), { said } = await control("Game house", face, press("Switch account"), press("Marlin 2"), press("Star Harbor"), press("Play"));
    expect(said).toContain("Marlin 2 is signed out");
    expect(state()).toMatchObject({ account: "Kestrel", asked: ["Marlin 2"], played: [], passwords: [] });
    const field = Number(/^(\d+) textfield/mu.exec((await control("Game house", { do: "read" })).said)?.[1]);
    const typed = await control("Game house", { do: "type", number: field, text: "hunter-2-long" });
    expect(typed.isError, typed.said).toBe(false);
    expect(typed.said).not.toContain("hunter-2-long");
    expect(typed.said).toContain("filled in, not shown");
    await control("Game house", press("Sign in"));
    expect(state().passwords).toEqual(["hunter-2-long"]);
  }, 90_000);

  run("stops at a question it was not told about", async () => {
    const face = await openHouse("question"), { said } = await control("Game house", face, press("Switch account"), press("Marlin 2"), press("Star Harbor"), press("Play"));
    expect(said).toContain("Your friends will get a message whenever you play.");
    expect(state().played).toEqual([]);
    await control("Game house", press("Keep it private"), press("Play"));
    expect(state()).toMatchObject({ shared: ["Keep it private"], played: [["Star Harbor", "Marlin 2"]] });
  }, 90_000);

  run("says that nothing is called Play when the button is called Start", async () => {
    const face = await openHouse("start"), { said, isError } = await control("Game house", face, press("Switch account"), press("Osprey"), press("Comet Run"), press("Play"));
    expect(isError, said).toBe(true);
    expect(state().played).toEqual([]);
  }, 90_000);

  run("shows a window that a program does not let it read, and presses in it by place", async () => {
    const face = await openHouse("blocks"), { said, isError, hasPicture } = await control("Game house", face, press("Switch account"));
    expect(isError, said).toBe(false);
    expect(said).toContain("does not let its windows be read");
    expect(hasPicture).toBe(true);
    const pressed = await control("Game house", { do: "press", x: 110, y: 200, headed: true });
    await expect.poll(() => state().account, { timeout: 5_000, message: pressed.said }).toBe("Marlin 2");
  }, 90_000);

  run("starts a program, fills it in and reads it back", async () => {
    const { said, isError } = await control("Character Map", { do: "open", url: "charmap" }, { do: "type", name: "Characters to copy :", text: "Second line" }, { do: "read" });
    expect(isError, said).toBe(false);
    expect(said).toContain("Second line");
    await desktop.call({ name: "desktop_close_app", arguments: { app: "charmap", force: true }, headed: false }, AbortSignal.timeout(10_000));
  }, 90_000);
});
