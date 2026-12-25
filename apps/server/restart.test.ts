import { expect, it, vi } from "vite-plus/test";
import type { CliOptions } from "./cli.ts";
import { serveUntilStopped } from "./cli.ts";
import { RESTART_EXIT_CODE, restartPolicy, STABLE_RUN_MS } from "./restart.ts";

it("one policy counts for every launcher: again only on 75, not while stopping, at most five in a row, and a run that stayed up starts the count again", () => {
  expect(RESTART_EXIT_CODE).toBe(75);
  let clock = 0;
  const policy = restartPolicy(() => clock);
  for (const code of [0, 1, 130, null]) expect(restartPolicy(() => clock).again(code)).toBe(false);
  expect(restartPolicy(() => clock).again(RESTART_EXIT_CODE, true)).toBe(false);
  for (let run = 0; run < 5; run++) expect(policy.again(RESTART_EXIT_CODE), `restart ${run + 1}`).toBe(true);
  expect(policy.again(RESTART_EXIT_CODE)).toBe(false);
  clock += STABLE_RUN_MS - 1;
  expect(policy.again(RESTART_EXIT_CODE)).toBe(false);
  clock += 1;
  expect(policy.again(RESTART_EXIT_CODE)).toBe(true);
  clock += STABLE_RUN_MS - 1;
  for (let run = 0; run < 4; run++) expect(policy.again(RESTART_EXIT_CODE)).toBe(true);
  expect(policy.again(RESTART_EXIT_CODE)).toBe(false);
});

const options = { command: "serve", port: 8799, dataDir: "/tmp/tako", tailscale: false, client: false, pair: true, json: false } as CliOptions;

it("`serve` starts the server again in the same process on 75, without a second pairing code or browser tab", async () => {
  const codes = [RESTART_EXIT_CODE, RESTART_EXIT_CODE, 0];
  const runs: CliOptions[] = [];
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect(await serveUntilStopped(options, async (next) => { runs.push(next); return codes.shift()!; })).toBe(0);
  } finally { log.mockRestore(); }
  expect(runs).toHaveLength(3);
  expect(runs[0]).toBe(options);
  for (const rerun of runs.slice(1)) expect(rerun).toMatchObject({ pair: false, open: false, port: 8799, dataDir: "/tmp/tako" });
});

it("`serve` stops after five restarts in a row, and passes any other exit straight through", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    let runs = 0;
    expect(await serveUntilStopped(options, async () => { runs++; return RESTART_EXIT_CODE; }, () => 0)).toBe(RESTART_EXIT_CODE);
    expect(runs).toBe(6);
    runs = 0;
    expect(await serveUntilStopped(options, async () => { runs++; return 1; })).toBe(1);
    expect(runs).toBe(1);
    let clock = 0;
    runs = 0;
    expect(await serveUntilStopped(options, async () => { clock += STABLE_RUN_MS; return ++runs < 9 ? RESTART_EXIT_CODE : 0; }, () => clock)).toBe(0);
    expect(runs).toBe(9);
  } finally { log.mockRestore(); }
});

it("`serve` starts the server again once on the version before when a self-updated one dies, and never on its own exits", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const codes = [1, 0];
    const launches: CliOptions[] = [];
    const rollBack = vi.fn(async () => launches.length === 1);
    expect(await serveUntilStopped(options, async (next) => { launches.push(next); return codes.shift()!; }, Date.now, rollBack)).toBe(0);
    expect(launches).toHaveLength(2);
    expect(launches[1]).toMatchObject({ pair: false, open: false });
    expect(rollBack).toHaveBeenCalledExactlyOnceWith("/tmp/tako");
    const never = vi.fn(async () => true);
    expect(await serveUntilStopped(options, async () => 0, Date.now, never)).toBe(0);
    expect(never).not.toHaveBeenCalled();
  } finally { log.mockRestore(); }
});
