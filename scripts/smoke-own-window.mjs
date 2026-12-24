import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { startGuard } from "../apps/desktop/computer-use/guard.mjs";

const program = (name) => fileURLToPath(new URL(`../release/win-unpacked/resources/${name}.exe`, import.meta.url));
const AGENT_DESKTOP = program("agent-desktop");
const POWERSHELL = path.join(process.env.WINDIR, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const STAND_IN_APP_WINDOW = `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form -Property @{ TopMost = $true; StartPosition = 'Manual'; Location = '200,200'; Size = '400,300' }
$button = New-Object Windows.Forms.Button -Property @{ Dock = 'Fill' }
$button.add_Click({ [Console]::WriteLine('pressed') })
$form.Controls.Add($button)
$form.add_Shown({ $form.Activate(); [Console]::WriteLine($form.Handle) })
[void]$form.ShowDialog()`;

const standInApp = spawn(POWERSHELL, ["-NoProfile", "-EncodedCommand", Buffer.from(STAND_IN_APP_WINDOW, "utf16le").toString("base64")], { stdio: ["ignore", "pipe", "inherit"] });
const said = createInterface({ input: standInApp.stdout });
const [handle] = await once(said, "line");
let presses = 0;
said.on("line", () => { presses++; });

async function pressesDuring(work) {
  const before = presses;
  const answer = await work();
  await sleep(500);
  return { presses: presses - before, answer };
}
const agentDesktop = (...args) => execFileSync(AGENT_DESKTOP, ["--headed", ...args], { stdio: ["ignore", "ignore", "inherit"] });
const CLICK = ["mouse-click", "--xy", "400,350"], ENTER = ["press", "return", "--window-id", `w-${handle}`];

async function withGuard(appPid, work) {
  const guard = startGuard({ file: program("stop-guard"), appPid, programs: [AGENT_DESKTOP], onOver: (news) => { throw new Error(`the guard ended: ${news}`); } });
  await work({
    begin: (...targets) => guard.begin(false, targets),
    bot: (args) => pressesDuring(async () => {
      const { id, answer } = await guard.begin(true, []);
      assert.equal(answer, "go");
      agentDesktop(...args);
      return guard.end(id, true);
    }),
  });
  guard.leave();
  await guard.gone;
}

async function personPresses() {
  const control = spawn(program("screen-control"), [], { stdio: ["pipe", "ignore", "inherit"] });
  control.stdin.write("area 200 200 400 300\nbutton 0 1 0.5 0.5\nbutton 0 0 0.5 0.5\n");
  await sleep(300);
  control.stdin.end();
  await once(control, "exit");
}

try {
  await withGuard(process.pid, async ({ bot, begin }) => {
    assert.deepEqual(await bot(CLICK), { presses: 1, answer: "ended" });
    assert.deepEqual(await bot(ENTER), { presses: 1, answer: "ended" });
    assert.equal((await begin(`w-${handle}`, `p-${standInApp.pid}`)).answer, "go");
  });
  await withGuard(standInApp.pid, async ({ bot, begin }) => {
    assert.deepEqual(await bot(CLICK), { presses: 0, answer: "own-window" });
    assert.deepEqual(await bot(ENTER), { presses: 0, answer: "own-window" });
    assert.equal((await begin(`w-${handle}`)).answer, "own-window");
    assert.equal((await begin(`p-${standInApp.pid}`)).answer, "own-window");
    assert.equal((await pressesDuring(personPresses)).presses, 1);
  });
  console.log("a bot's mouse and keys stay out of the app's own windows");
} finally {
  standInApp.kill();
}
