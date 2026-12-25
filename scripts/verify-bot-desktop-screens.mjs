import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { connectDesktop, eventually, httpFixture, saveFixtureForm } from "./testing/bot-desktop-fixture.mjs";

const image = process.env.TAKO_VERIFY_DESKTOP_IMAGE;
assert.ok(image, "select the desktop image with TAKO_VERIFY_DESKTOP_IMAGE");
const evidence = await mkdtemp(join(tmpdir(), "tako-screens-"));
process.env.TAKO_DATA_DIR = join(evidence, "server-data");
process.env.TAKO_VPS_DOCKER = "local";
const { desktopPictureOn, desktopProbeOn } = await import("../apps/server/computers/virtual/virtual-screen.ts");
const { createSharedScreenBroker, independentScreenExecArgs, independentScreenTarget } = await import("../apps/server/shared-desktop-screens.ts");
const { createVpsScreenRuntime } = await import("../apps/server/vps-screen.ts");
const { boxChromeExecArgs, boxChromeRelay } = await import("../apps/server/vps-local.ts");

const run = promisify(execFile);
const docker = async args => (await run("docker", args, { timeout: 45_000, maxBuffer: 16 * 1024 * 1024 })).stdout.trim();
const receipt = { image: await docker(["image", "inspect", image, "--format", "{{.Id}}"]), evidence, ok: false };
const runtime = createVpsScreenRuntime();
const { signal } = new AbortController();
let container, broker;

async function visit(target, path) {
  const relay = await boxChromeRelay(() => spawn("docker", boxChromeExecArgs(container, target), { stdio: ["pipe", "pipe", "ignore"] }));
  try {
    await eventually(() => fetch(`${relay.url}/json/new?http://127.0.0.1:8765${path}`, { method: "PUT", signal: AbortSignal.timeout(10_000) }), page => page.ok, `the browser on screen ${target.display} did not open ${path}`);
  } finally { relay.close(); }
}

async function keepsItsCookie(target) {
  await exec(["rm", "-f", `/tmp/cookie-${target.display}.json`]);
  await visit(target, `/observe?screen=${target.display}`);
  await eventually(() => exec(["cat", `/tmp/cookie-${target.display}.json`]), answer => JSON.parse(answer).cookie === `FixtureScreen=screen-${target.display}`, `screen ${target.display} lost its own cookie`);
}

const exec = args => docker(["exec", "-u", "1000:1000", container, ...args]);

try {
  container = await docker([
    "run", "--rm", "-d", "--name", `tako-screens-${process.pid}`, "--label", "io.github.hoangvu12.tako.verification=screens",
    "--network", "none", "--user", "1000:1000", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--read-only", "--memory", "4g", "--cpus", "2", "--pids-limit", "4096", "--shm-size", "512m",
    "--tmpfs", "/home/cua:rw,nosuid,nodev,size=512m,uid=1000,gid=1000,mode=0700",
    "--tmpfs", "/tmp:rw,nosuid,nodev,size=512m", "--tmpfs", "/run:rw,nosuid,nodev,size=128m,uid=1000,gid=1000,mode=0755",
    "-e", "TAKO_START_URL=about:blank", "--entrypoint", "/usr/local/bin/tako-session", receipt.image,
  ]);
  await docker(desktopProbeOn(container, 20_000));
  await docker(["exec", "-d", "-u", "1000:1000", container, "python3", "-I", "-c", httpFixture]);

  const computer = { sshAlias: "this-server", ownerId: "fixture-team", containerId: container };
  broker = createSharedScreenBroker({ ...runtime, revoke() {} });
  const started = performance.now();
  const leases = await Promise.all(["fixture-alice", "fixture-bob"].map(bot => broker.acquire(computer, bot, { kind: "turn" })));
  receipt.startMs = Math.round(performance.now() - started);
  const targets = leases.map(lease => lease.target);

  for (const target of targets) await visit(target, `/cookie?value=screen-${target.display}`);
  for (const target of targets) await keepsItsCookie(target);
  for (const target of targets) await visit(target, "/");
  const formsAt = performance.now();
  await Promise.all(targets.map(async target => {
    const desktop = await connectDesktop(container, target);
    try { await saveFixtureForm(desktop, `Typed on screen ${target.display}`); }
    finally { await desktop.close(); }
  }));
  const saved = await eventually(() => exec(["cat", "/tmp/submissions"]), text => text.split("\n").length === targets.length, "a form was not saved");
  receipt.formsMs = Math.round(performance.now() - formsAt);
  assert.deepEqual(saved.split("\n").sort(), targets.map(target => `Typed on screen ${target.display}`).sort());
  for (const target of targets) await writeFile(join(evidence, `screen-${target.display}.jpg`), Buffer.from(await docker(desktopPictureOn(container, target)), "base64"));

  for (const lease of leases) lease.release();
  await broker.close();
  broker = undefined;
  const [first, second] = targets.map(target => independentScreenTarget(target.botId, target.display));
  await runtime.start(computer, first, signal);
  assert.equal(JSON.parse(await docker(independentScreenExecArgs(container, "stop", targets[0]))).stopped, false, "an old lease stopped the screen's new owner");
  await keepsItsCookie(first);
  await runtime.reset(computer, signal);
  await docker(desktopProbeOn(container));
  await runtime.start(computer, second, signal);
  await keepsItsCookie(second);
  receipt.ok = true;
} finally {
  await broker?.close();
  if (container) {
    await writeFile(join(evidence, "container.log"), await docker(["logs", container]));
    await docker(["stop", "--time", "2", container]);
  }
  await writeFile(join(evidence, "receipt.json"), JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify(receipt, null, 2));
}
