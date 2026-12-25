import { DOCKER_NAMES } from "../desktop/app-names.mjs";
import { independentScreenTarget } from "./shared-desktop-screens.ts";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { createServer, type Server } from "node:net";

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));
vi.mock("node:child_process", async () => ({
  ...(await vi.importActual<typeof import("node:child_process")>("node:child_process")),
  spawn: spawnMock,
}));

import { BOT_DESKTOP_IMAGE, BOT_DESKTOP_LABEL, BOT_DESKTOP_MODE_LABEL, BOT_DESKTOP_NETWORK, BOT_DESKTOP_VERSION } from "../../packages/shared/bot-desktop.ts";
import { botDesktopVolume, STRICT_CAPABILITIES } from "./bot-desktop.ts";
import { desktopProbeOn } from "./computers/virtual/virtual-screen.ts";
import { PIDS_LIMIT } from "./container-limits.ts";
import { resetVpsCapacityForTests, setVpsCapacityHost } from "./vps-capacity.ts";
import type { AppConfig } from "./config.ts";
import { THIS_SERVER_VPS } from "./vps-local.ts";
import {
  VPS_CONTAINER_LABEL,
  VPS_ENVIRONMENT_LABEL,
  VPS_MANAGED_LABEL,
  VPS_VIEWER_LABEL,
  vpsComputerAction,
  vpsComputerJoin,
  vpsDesktopConnection,
  closeVpsDesktopTunnel,
  closeAllVpsDesktopTunnels,
  vpsComputerScreenshot,
  vpsComputerStatus,
  vpsDesktop,
  vpsContainerName,
  vpsDockerArgs,
  vpsLifecycleBusy,
  vpsSshTunnelArgs,
  vpsStartsForTurn,
  vpsUnavailableHint,
  inspectVpsForAuto,
  vpsTransportTiming,
  type VpsCommandOptions,
  type VpsCommandRunner,
} from "./vps-computer.ts";

beforeAll(() => { vpsTransportTiming.retryDelays = [0, 0]; });

const BOT_ID = "bot-1234-abcd";
const CONFIG: AppConfig = { vps: { sshAlias: "production-vps" } };
const IMAGE_ID = `sha256:${"a".repeat(64)}`;
const CONTAINER_ID = "b".repeat(64);
const screenshot = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(600), Buffer.from([0xff, 0xd9])]);
const probes = (args: string[]) => args.includes("tako-probe");
const takesPicture = (args: string[]) => args.includes("/usr/bin/python3");
const creates = (args: string[]) => args[2] === "run" && args[3] === "-d";

let fixtureBootMs = Date.parse("2026-11-01T00:00:00Z");

function fixture({
  image = true,
  container = true,
  running = true,
  managed = true,
  mounts = false,
  publicPorts = false,
  publishAllPorts = false,
  deviceRequests = false,
  networkMode = BOT_DESKTOP_NETWORK,
  containerImageId = IMAGE_ID,
  inspectedImageId = IMAGE_ID,
  fetchedImageId,
  containerId = CONTAINER_ID,
  privileged = false,
  pidMode = "",
  ipcMode = "private",
  capAdd = STRICT_CAPABILITIES.map((cap) => `CAP_${cap}`),
  screenshotValid = true,
  screenshotCaptureFails = false,
  desktopProbeFails = false,
  securityOpt = ["no-new-privileges"],
  restartPolicyName = "no",
  hostConfig = {},
  cgroupnsMode = "private",
  keepsFiles = true,
  imageLabelsMatch = true,
  environmentId = null,
  startedAt = new Date(++fixtureBootMs).toISOString(),
}: {
  image?: boolean;
  container?: boolean;
  running?: boolean;
  managed?: boolean;
  mounts?: boolean;
  publicPorts?: boolean;
  publishAllPorts?: boolean;
  deviceRequests?: boolean;
  networkMode?: string;
  containerImageId?: string;
  inspectedImageId?: string;
  fetchedImageId?: string;
  containerId?: string;
  privileged?: boolean;
  pidMode?: string;
  ipcMode?: string;
  capAdd?: string[];
  screenshotValid?: boolean;
  screenshotCaptureFails?: boolean;
  desktopProbeFails?: boolean;
  securityOpt?: string[];
  restartPolicyName?: string;
  hostConfig?: Record<string, unknown>;
  cgroupnsMode?: string;
  keepsFiles?: boolean;
  imageLabelsMatch?: boolean;
  environmentId?: string | null;
  startedAt?: unknown;
} = {}) {
  const name = vpsContainerName(BOT_ID);
  const home = { Type: "volume", Name: botDesktopVolume(name), Destination: "/home/cua", Driver: "local" };
  const calls: Array<{ args: string[]; options?: VpsCommandOptions }> = [];
  const state = { image, container, running, imageLabelsMatch, inspectedImageId, containerImageId, startedAt };
  const runner: VpsCommandRunner = async (args, options) => {
    calls.push({ args, options });
    const command = args[2];
    if (command === "image") {
      // The real daemon phrases a clean absence this way; anything else reads as a transport failure.
      if (!state.image) throw new Error(`Error: No such image: ${BOT_DESKTOP_IMAGE}`);
      return {
        stdout: JSON.stringify([{
          Config: { Labels: { [BOT_DESKTOP_LABEL]: state.imageLabelsMatch ? BOT_DESKTOP_VERSION : "1" } },
          Id: state.inspectedImageId,
        }]),
        stderr: "",
      };
    }
    if (command === "inspect") {
      if (!state.container) throw new Error(`Error: No such object: ${name}`);
      return {
        stdout: JSON.stringify([{
          Config: {
            Image: state.image ? BOT_DESKTOP_IMAGE : "old-image",
            Env: ["VNC_PW=viewer-secret", "TAKO_MODE=strict"],
            Labels: {
              [VPS_MANAGED_LABEL]: managed ? "1" : "0",
              [VPS_CONTAINER_LABEL]: managed ? name : "other-container",
              ...(keepsFiles ? { [BOT_DESKTOP_LABEL]: BOT_DESKTOP_VERSION, [BOT_DESKTOP_MODE_LABEL]: "strict" } : {}),
              [VPS_VIEWER_LABEL]: "1",
              ...(environmentId ? { [VPS_ENVIRONMENT_LABEL]: environmentId } : {}),
            },
          },
           Id: containerId,
          Image: state.image ? state.containerImageId : "old-image-id",
          HostConfig: {
            Binds: mounts ? ["/host:/container"] : [],
            VolumesFrom: [],
            NetworkMode: networkMode,
            PortBindings: publicPorts ? { "6901/tcp": [{ HostIp: "0.0.0.0" }] } : {},
            PublishAllPorts: publishAllPorts,
            ReadonlyRootfs: true,
            Runtime: "runc",
            PidsLimit: PIDS_LIMIT,
            CapDrop: ["ALL"],
            CapAdd: capAdd,
            Privileged: privileged,
            PidMode: pidMode,
            IpcMode: ipcMode,
            UTSMode: "",
            Devices: [],
            DeviceRequests: deviceRequests ? [{ Driver: "nvidia" }] : [],
            SecurityOpt: securityOpt,
            UsernsMode: "",
            CgroupnsMode: cgroupnsMode,
            AutoRemove: false,
            RestartPolicy: { Name: restartPolicyName, MaximumRetryCount: 0 },
            ...hostConfig,
          },
          NetworkSettings: {
            Networks: { [networkMode]: { IPAddress: "172.17.0.5" } },
          },
          Mounts: [...(keepsFiles ? [home] : []), ...(mounts ? [{ Type: "bind", Source: "/host", Destination: "/container" }] : [])],
          State: { Running: state.running, StartedAt: state.startedAt },
        }]),
        stderr: "",
      };
    }
    if (command === "exec") {
      if (takesPicture(args)) {
        if (screenshotCaptureFails) throw new Error("capture failed");
        return { stdout: screenshotValid ? screenshot.toString("base64") : "not-an-image", stderr: "" };
      }
      if (probes(args) && desktopProbeFails) throw new Error("its screen did not start");
      return { stdout: "", stderr: "" };
    }
    if (command === "network" && args[3] === "inspect") throw new Error(`Error: No such network: ${BOT_DESKTOP_NETWORK}`);
    if (["network", "info", "update"].includes(command!)) return { stdout: "", stderr: "" };
    if (command === "pull") {
      state.image = true;
      state.imageLabelsMatch = true;
      state.inspectedImageId = fetchedImageId ?? state.inspectedImageId;
      return { stdout: "pulled\n", stderr: "" };
    }
    if (command === "run") {
      if (!creates(args)) return { stdout: "", stderr: "" };
      state.container = true;
      state.running = true;
      state.containerImageId = args.at(-1) ?? state.containerImageId;
      return { stdout: `${name}\n`, stderr: "" };
    }
    if (command === "start") {
      state.running = true;
      return { stdout: `${name}\n`, stderr: "" };
    }
    if (command === "stop") {
      state.running = false;
      return { stdout: `${name}\n`, stderr: "" };
    }
    if (command === "rm") {
      state.container = false;
      state.running = false;
      return { stdout: `${name}\n`, stderr: "" };
    }
    throw new Error(`unexpected Docker command ${command}`);
  };
  return { calls, runner, state, name };
}

function boxDockerArgs(args: string[]): string[] {
  if (!args.includes("--")) return args;
  const words = [...args.at(-1)!.matchAll(/'((?:[^']|'\\'')*)'/g)].map((match) => match[1]!.replace(/'\\''/g, "'"));
  return ["-H", `ssh://${args.at(-2)}`, ...words.slice(1)];
}

function mockTransport(runner: VpsCommandRunner): void {
  spawnMock.mockImplementation((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new Writable({ write: (_chunk, _encoding, callback) => callback() }),
      stdout: new PassThrough(), stderr: new PassThrough(),
      kill: () => true,
    });
    queueMicrotask(() => {
      void runner(boxDockerArgs(args)).then((output) => {
        child.stdout.end(output.stdout);
        child.stderr.end(output.stderr);
        child.emit("close", 0, null);
      }, (error: Error) => {
        child.stderr.end(error.message);
        child.emit("close", 1, null);
      });
    });
    return child;
  });
}

describe("VPS computer", () => {
  it("uses a deterministic, bot-id-derived managed container name", () => {
    expect(vpsContainerName(BOT_ID)).toBe(vpsContainerName(BOT_ID));
    expect(vpsContainerName(BOT_ID)).not.toBe(vpsContainerName("another-bot"));
    expect(vpsContainerName(BOT_ID)).toMatch(new RegExp(`^${DOCKER_NAMES.vpsPrefix}-[a-z0-9-]+$`));
  });

  it("passes the SSH target as one validated Docker argv value", () => {
    expect(vpsDockerArgs("production-vps", ["info"])).toEqual(["-H", "ssh://production-vps", "info"]);
    for (const alias of ["production-vps;touch", "ssh://production-vps", "-H", "--host=evil", "prod vps", "prod\n-v"] ) {
      expect(() => vpsDockerArgs(alias, ["info"])).toThrow(/alias/);
    }
  });

  it("keeps the live desktop behind a validated loopback SSH forward", () => {
    const args = vpsSshTunnelArgs("production-vps", 45678, "172.17.0.5");
    expect(args).toContain("127.0.0.1:45678:172.17.0.5:6901");
    expect(args.at(-1)).toBe("production-vps");
    expect(vpsSshTunnelArgs("production-vps", 45678, "172.17.0.5", null, 6921)).toContain("127.0.0.1:45678:172.17.0.5:6921");
    for (const port of [6900, 6922, 6921.5]) expect(() => vpsSshTunnelArgs("production-vps", 45678, "172.17.0.5", null, port)).toThrow(/port/);
    expect(args).toContain("ExitOnForwardFailure=yes");
    expect(vpsSshTunnelArgs("production-vps", 45678, "172.17.0.5", "/data/ssh/config").slice(0, 3)).toEqual(["-F", "/data/ssh/config", "-N"]);
    expect(vpsSshTunnelArgs("production-vps", 45678, "172.17.0.5", null)[0]).toBe("-N");
    expect(() => vpsSshTunnelArgs("production-vps", 80, "172.17.0.5")).toThrow(/port/);
    expect(() => vpsSshTunnelArgs("production-vps", 45678, "203.0.113.8")).toThrow(/private/);
  });

  it("reports a ready container only when image, labels, isolation, mounts, network, and its screen pass", async () => {
    const fake = fixture();
    const status = await vpsComputerStatus(CONFIG, BOT_ID, fake.runner);
    expect(status).toMatchObject({
      configured: true,
      daemonUp: true,
      image: true,
      imageMatches: true,
      managed: true,
      network: "private",
      mounts: "none",
      security: "hardened",
      desktopReady: true,
      ready: true,
      problem: null,
    });
    expect(fake.calls[0]?.args).toEqual(["-H", "ssh://production-vps", "image", "inspect", BOT_DESKTOP_IMAGE]);
    expect(fake.calls.some(({ args }) => args[2] === "info")).toBe(false);
    const execs = fake.calls.filter(({ args }) => args[2] === "exec");
    expect(execs).toHaveLength(1);
    expect(execs[0]!.args).toEqual(expect.arrayContaining([CONTAINER_ID, "DISPLAY=:1", "tako-probe"]));
  });

  it("needs two transport round trips to validate an already-running desktop", async () => {
    vi.useFakeTimers();
    try {
      const fake = fixture();
      const runner: VpsCommandRunner = async (args, options) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return fake.runner(args, options);
      };
      const started = Date.now();
      const status = vpsComputerStatus(CONFIG, BOT_ID, runner);
      await vi.advanceTimersByTimeAsync(200);
      expect((await status).ready).toBe(true);
      expect(Date.now() - started).toBe(200);
      expect(fake.calls).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { Memory: 1024 ** 3, MemorySwap: 2 * 1024 ** 3, NanoCpus: 4_000_000_000, PidsLimit: 1024, ShmSize: 1024 ** 3, OomKillDisable: true },
    { Memory: 0, MemorySwap: -1, NanoCpus: 0, PidsLimit: -1, ShmSize: 64 * 1024 ** 2, OomKillDisable: null },
  ])("reuses a VPS container with operator-selected resources: %j", async (hostConfig) => {
    const fake = fixture({ hostConfig });
    expect(await vpsComputerStatus(CONFIG, BOT_ID, fake.runner)).toMatchObject({ security: "hardened", ready: true });
    expect((await vpsComputerAction("provision", CONFIG, BOT_ID, fake.runner)).ready).toBe(true);
    expect(fake.calls.some(({ args }) => ["rm", "run", "build", "pull"].includes(args[2]!))).toBe(false);
  });

  it("raises a VPS desktop made under the old 512 process cap in place, once, and leaves a chosen cap alone", async () => {
    const updates = (fake: ReturnType<typeof fixture>) => fake.calls.filter(({ args }) => args[2] === "update").map(({ args }) => args.slice(2));
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const old = fixture({ containerId: "d".repeat(64), hostConfig: { PidsLimit: 512 } });
    await vpsComputerStatus(CONFIG, BOT_ID, old.runner);
    await settle();
    await vpsComputerStatus(CONFIG, BOT_ID, old.runner);
    await settle();
    expect(updates(old)).toEqual([["update", "--pids-limit", String(PIDS_LIMIT), "d".repeat(64)]]);
    const chosen = fixture({ containerId: "e".repeat(64), hostConfig: { PidsLimit: 1024 } });
    await vpsComputerStatus(CONFIG, BOT_ID, chosen.runner);
    await settle();
    expect(updates(chosen)).toEqual([]);
  });

  it.each(["no", "always", "on-failure", "unless-stopped"])(
    "reuses a VPS container with operator-selected restart policy %s", async (restartPolicyName) => {
      const fake = fixture({ restartPolicyName });
      expect(await vpsComputerStatus(CONFIG, BOT_ID, fake.runner)).toMatchObject({ security: "hardened", ready: true });
      expect((await vpsComputerAction("provision", CONFIG, BOT_ID, fake.runner)).ready).toBe(true);
      expect(fake.calls.some(({ args }) => ["rm", "run"].includes(args[2]!))).toBe(false);
    },
  );

  it("refuses host mounts, public ports, and unowned containers", async () => {
    const mounted = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ mounts: true }).runner);
    expect(mounted.ready).toBe(false);
    expect(mounted.mounts).toBe("unsafe");

    const publicPorts = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ publicPorts: true }).runner);
    expect(publicPorts.ready).toBe(false);
    expect(publicPorts.network).toBe("unsafe");

    const publishedAll = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ publishAllPorts: true }).runner);
    expect(publishedAll.ready).toBe(false);
    expect(publishedAll.network).toBe("unsafe");

    const devices = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ deviceRequests: true }).runner);
    expect(devices.ready).toBe(false);
    expect(devices.security).toBe("unsafe");

    const sharedNetwork = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ networkMode: "shared-net" }).runner);
    expect(sharedNetwork.ready).toBe(false);
    expect(sharedNetwork.network).toBe("unsafe");

    const hostNetwork = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ networkMode: "host" }).runner);
    expect(hostNetwork.ready).toBe(false);
    expect(hostNetwork.network).toBe("unsafe");

    const privileged = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ privileged: true }).runner);
    expect(privileged.ready).toBe(false);
    expect(privileged.security).toBe("unsafe");

    const hostNamespaces = await vpsComputerStatus(
      CONFIG,
      BOT_ID,
      fixture({ pidMode: "host", ipcMode: "host" }).runner,
    );
    expect(hostNamespaces.ready).toBe(false);
    expect(hostNamespaces.security).toBe("unsafe");

    const extraCapability = await vpsComputerStatus(
      CONFIG,
      BOT_ID,
      fixture({ capAdd: ["CAP_NET_ADMIN", "CAP_SETUID", "CAP_SETGID", "CAP_SYS_ADMIN"] }).runner,
    );
    expect(extraCapability.ready).toBe(false);
    expect(extraCapability.security).toBe("unsafe");

    const unsafeProfile = await vpsComputerStatus(
      CONFIG,
      BOT_ID,
      fixture({ securityOpt: ["no-new-privileges", "seccomp=unconfined"], cgroupnsMode: "host" }).runner,
    );
    expect(unsafeProfile.ready).toBe(false);
    expect(unsafeProfile.security).toBe("unsafe");

    const autoRemove = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ hostConfig: { AutoRemove: true } }).runner);
    expect(autoRemove.ready).toBe(false);
    expect(autoRemove.security).toBe("unsafe");

    const wrongImage = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ containerImageId: "c".repeat(64) }).runner);
    expect(wrongImage.ready).toBe(false);
    expect(wrongImage.imageMatches).toBe(false);

    const malformedImageId = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ inspectedImageId: "--help" }).runner);
    expect(malformedImageId.ready).toBe(false);
    expect(malformedImageId.image).toBe(false);

    const malformedContainerId = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ containerId: "--help" }).runner);
    expect(malformedContainerId.ready).toBe(false);
    expect(malformedContainerId.container_id).toBeNull();

    const unowned = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ managed: false }).runner);
    expect(unowned.ready).toBe(false);
    expect(unowned.managed).toBe(false);
  });

  it("lets explicit provisioning fetch the image and make the computer", async () => {
    const provision = fixture({ image: false, container: false });
    const status = await vpsComputerAction("provision", CONFIG, BOT_ID, provision.runner);
    expect(status.ready).toBe(true);
    const run = provision.calls.find(({ args }) => creates(args))!.args;
    expect(run.at(-1)).toBe(IMAGE_ID);
    expect(run.join(" ")).toContain(`--label ${VPS_MANAGED_LABEL}=1`);
    expect(run.join(" ")).toContain(`--label ${VPS_VIEWER_LABEL}=1`);
    expect(run.find((arg) => arg.startsWith(`${VPS_ENVIRONMENT_LABEL}=`)))
      .toMatch(new RegExp(`^${DOCKER_NAMES.label("environment").replaceAll(".", "\\.")}=[0-9a-f-]{36}$`, "i"));
    expect(run.some((arg) => /^VNC_PW=[A-Za-z0-9_-]{8,}$/.test(arg))).toBe(true);
  });

  it("makes the computer from the image it fetched, not from the older one the host had", async () => {
    const staleImageId = `sha256:${"b".repeat(64)}`;
    const provision = fixture({
      image: true,
      imageLabelsMatch: false,
      container: false,
      inspectedImageId: staleImageId,
      fetchedImageId: IMAGE_ID,
    });

    const status = await vpsComputerAction("provision", CONFIG, BOT_ID, provision.runner);
    expect(status.ready).toBe(true);
    const run = provision.calls.find(({ args }) => creates(args))?.args ?? [];
    expect(run.at(-1)).toBe(IMAGE_ID);
    expect(run.at(-1)).not.toBe(staleImageId);
  });

  it("starts and sleeps only the managed container, never the VPS", async () => {
    const start = fixture({ running: false });
    const started = await vpsComputerAction("start", CONFIG, BOT_ID, start.runner);
    expect(started.container).toBe("running");
    expect(start.calls.some(({ args }) => args[2] === "start")).toBe(true);
    expect(start.calls.some(({ args }) => ["rm", "system", "reboot", "shutdown"].includes(args[2]!))).toBe(false);

    const stop = fixture();
    const stopped = await vpsComputerAction("stop", CONFIG, BOT_ID, stop.runner);
    expect(stopped.container).toBe("stopped");
    expect(stop.calls.some(({ args }) => args[2] === "stop" && args.slice(3).join(" ") === `--time 10 ${CONTAINER_ID}`)).toBe(true);
    expect(stop.calls.some(({ args }) => ["rm", "system", "reboot", "shutdown"].includes(args[2]!))).toBe(false);
  });

  it("cancels an idle stop after inspection when activity resumes or the container changed", async () => {
    const fake = fixture();
    let allowed = true;
    const runner: VpsCommandRunner = async (args, options) => {
      const result = await fake.runner(args, options);
      if (args[2] === "inspect") allowed = false;
      return result;
    };
    await expect(vpsComputerAction("stop", CONFIG, BOT_ID, runner, {
      expectedContainerId: CONTAINER_ID, stillAllowed: () => allowed,
    })).rejects.toMatchObject({ code: "vps_action_cancelled" });
    expect(fake.calls.some(({ args }) => args[2] === "stop")).toBe(false);
    await expect(vpsComputerAction("stop", CONFIG, BOT_ID, fake.runner, {
      expectedContainerId: "e".repeat(64), stillAllowed: () => true,
    })).rejects.toMatchObject({ code: "vps_container_changed" });
    expect(fake.calls.some(({ args }) => args[2] === "stop")).toBe(false);
  });

  it("wakes a stopped desktop under the new limits, and holds it asleep while the host is full of busy desktops", async () => {
    resetVpsCapacityForTests();
    const fake = fixture({ running: false });
    let busyHost = false;
    const runner: VpsCommandRunner = async (args, options) => {
      const command = args[2];
      if (command === "info") { fake.calls.push({ args, options }); return { stdout: String(12 * 1024 ** 3), stderr: "" }; }
      if (command === "ps") {
        fake.calls.push({ args, options });
        const others = busyHost ? Array.from({ length: 6 }, (_, index) => `${DOCKER_NAMES.vpsPrefix}-busy${index}-${"b".repeat(11)}${index}\t\t${DOCKER_NAMES.vpsPrefix}-busy${index}-${"b".repeat(11)}${index}`) : [];
        return { stdout: others.join("\n"), stderr: "" };
      }
      if (command === "update") { fake.calls.push({ args, options }); return { stdout: "", stderr: "" }; }
      return fake.runner(args, options);
    };
    setVpsCapacityHost({ owned: () => new Set(Array.from({ length: 6 }, (_, index) => `${DOCKER_NAMES.vpsPrefix}-busy${index}-${"b".repeat(11)}${index}`)), sleepLeastRecent: async () => false });
    try {
      busyHost = true;
      vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
      const refused = vpsComputerAction("provision", CONFIG, BOT_ID, runner).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(await refused).toMatchObject({ code: "vps_capacity_full" });
      vi.useRealTimers();
      expect(fake.calls.some(({ args }) => args[2] === "start")).toBe(false);
      busyHost = false;
      expect((await vpsComputerAction("provision", CONFIG, BOT_ID, runner)).ready).toBe(true);
      const commands = fake.calls.map(({ args }) => args.slice(2).join(" "));
      const update = commands.findIndex(command => command.startsWith("update --memory 1536m --memory-swap 1536m --cpu-shares 256 --restart no"));
      expect(update).toBeGreaterThanOrEqual(0);
      expect(commands.findIndex(command => command.startsWith("start "))).toBeGreaterThan(update);
    } finally { vi.useRealTimers(); setVpsCapacityHost(null); resetVpsCapacityForTests(); }
  });

  it("announces preparation only when the computer must be created or started", async () => {
    const ready = vi.fn();
    await vpsComputerAction("provision", CONFIG, BOT_ID, fixture().runner, { onStarting: ready });
    expect(ready).not.toHaveBeenCalled();
    const starting = vi.fn();
    await vpsComputerAction("provision", CONFIG, BOT_ID, fixture({ running: false }).runner, { onStarting: starting });
    expect(starting).toHaveBeenCalledTimes(1);
  });

  it("serializes concurrent provisioning for the same bot", async () => {
    const fake = fixture({ image: false, container: false });
    const results = await Promise.all([
      vpsComputerAction("provision", CONFIG, BOT_ID, fake.runner),
      vpsComputerAction("provision", CONFIG, BOT_ID, fake.runner),
    ]);
    expect(results.every((status) => status.ready)).toBe(true);
    expect(fake.calls.filter(({ args }) => creates(args))).toHaveLength(1);
  });

  it("finishes a shared start for the second bot when the first is stopped, and tells the second it is starting", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fake = fixture({ image: false, container: false });
    let reachPull!: () => void;
    const pulling = new Promise<void>((resolve) => { reachPull = resolve; });
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "pull") { reachPull(); await gate; }
      return fake.runner(args, options);
    };
    let firstRuns = true;
    const first = vpsComputerAction("provision", CONFIG, BOT_ID, runner, { stillAllowed: () => firstRuns });
    await pulling;
    let hearStarting!: () => void;
    const toldStarting = new Promise<void>((resolve) => { hearStarting = resolve; });
    const second = vpsComputerAction("provision", CONFIG, BOT_ID, runner, { stillAllowed: () => true, onStarting: hearStarting });
    await toldStarting;
    firstRuns = false;
    release();
    expect((await Promise.all([first, second])).map((status) => status.ready)).toEqual([true, true]);
    expect(fake.calls.filter(({ args }) => creates(args))).toHaveLength(1);
  });

  it("tells a bot that joins while the computer's image is being built that it is being built", async () => {
    let finishBuild!: () => void;
    const built = new Promise<void>((resolve) => { finishBuild = resolve; });
    let reachBuild!: () => void;
    const building = new Promise<void>((resolve) => { reachBuild = resolve; });
    const fake = fixture({ image: false, container: false });
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "pull") throw new Error("registry unreachable");
      if (args[2] !== "build") return fake.runner(args, options);
      reachBuild();
      await built;
      return fake.runner(args.with(2, "pull"), options);
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = vpsComputerAction("provision", CONFIG, BOT_ID, runner);
    await building;
    const told: string[] = [];
    const second = vpsComputerAction("provision", CONFIG, BOT_ID, runner, { onProgress: (step) => told.push(step) });
    finishBuild();
    expect((await second).ready).toBe(true);
    expect(told).toEqual(["building"]);
    await first;
    warn.mockRestore();
  });

  it("returns an already-ready provision after one fresh inspection", async () => {
    const fake = fixture();
    expect((await vpsComputerAction("provision", CONFIG, BOT_ID, fake.runner)).ready).toBe(true);
    expect(fake.calls.filter(({ args }) => args[2] === "image")).toHaveLength(1);
    expect(fake.calls.filter(({ args }) => probes(args))).toHaveLength(1);
  });

  it("shares a slow provision instead of rejecting its second caller after five seconds", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fake = fixture({ image: false, container: false });
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "pull") await gate;
      return fake.runner(args, options);
    };
    const first = vpsComputerAction("provision", CONFIG, BOT_ID, runner);
    let secondFailure: unknown;
    const second = vpsComputerAction("provision", CONFIG, BOT_ID, runner).catch((error) => { secondFailure = error; return null; });
    try {
      await vi.advanceTimersByTimeAsync(6_000);
      expect(secondFailure).toBeUndefined();
      release();
      const results = await Promise.all([first, second]);
      expect(results[0]).toEqual(results[1]);
      expect(fake.calls.filter(({ args }) => creates(args))).toHaveLength(1);
      expect(fake.calls.filter(({ args }) => probes(args))).toHaveLength(1);
    } finally {
      release();
      await Promise.allSettled([first, second]);
      vi.useRealTimers();
    }
  });

  it.each(["provision", "auto"] as const)("waits through a normal slow preview before %s readiness", async (mode) => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fake = fixture();
    const runner: VpsCommandRunner = async (args, options) => {
      if (takesPicture(args)) await gate;
      return fake.runner(args, options);
    };
    const preview = vpsComputerScreenshot(CONFIG, BOT_ID, runner);
    await vi.advanceTimersByTimeAsync(0);
    let failure: unknown;
    const readiness = (mode === "provision"
      ? vpsComputerAction("provision", CONFIG, BOT_ID, runner)
      : inspectVpsForAuto(CONFIG, BOT_ID, runner)).catch((error) => { failure = error; return null; });
    try {
      await vi.advanceTimersByTimeAsync(6_000);
      expect(failure).toBeUndefined();
      expect(vpsLifecycleBusy()).toBe(true);
      release();
      await preview;
      expect((await readiness)?.ready).toBe(true);
      expect(vpsLifecycleBusy()).toBe(false);
    } finally {
      release();
      await Promise.allSettled([preview, readiness]);
      vi.useRealTimers();
    }
  });

  it("shares one Auto inspection among turns that ask while it runs, never jumping a stop queued behind it", async () => {
    const config: AppConfig = { vps: { sshAlias: "burst-vps" } };
    const fake = fixture();
    let release!: () => void;
    let gate = new Promise<void>((resolve) => { release = resolve; });
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "image") await gate;
      return fake.runner(args, options);
    };
    const inspections = () => fake.calls.filter(({ args }) => args[2] === "image").length;
    const burst = [1, 2, 3].map(() => inspectVpsForAuto(config, BOT_ID, runner));
    release();
    expect((await Promise.all(burst)).map((status) => status.ready)).toEqual([true, true, true]);
    expect(inspections()).toBe(1);

    gate = new Promise<void>((resolve) => { release = resolve; });
    const running = inspectVpsForAuto(config, BOT_ID, runner);
    const stop = vpsComputerAction("stop", config, BOT_ID, runner);
    const after = inspectVpsForAuto(config, BOT_ID, runner);
    release();
    expect((await running).ready).toBe(true);
    expect((await stop).container).toBe("stopped");
    expect(await after).toMatchObject({ ready: false, container: "stopped" });
  });

  it("keeps provisioning and readiness checks on the alias captured at operation start", async () => {
    const fake = fixture({ container: false });
    const config: AppConfig = { vps: { sshAlias: "original-vps" } };
    const runner: VpsCommandRunner = async (args, options) => {
      const result = await fake.runner(args, options);
      if (creates(args)) config.vps!.sshAlias = "replacement-vps";
      return result;
    };

    expect((await vpsComputerAction("provision", config, BOT_ID, runner)).ready).toBe(true);
    expect(fake.calls.some(({ args }) => creates(args))).toBe(true);
    expect(fake.calls.every(({ args }) => args[1] === "ssh://original-vps")).toBe(true);
  });

  it("runs agent-desktop in the container it was given, and tells a restarted one from the one before", () => {
    const computer = vpsDesktop("production-vps", { containerId: CONTAINER_ID, startedAt: "2026-11-01T00:00:00Z" }, null);
    const args = boxDockerArgs(computer.program.args);
    expect(computer.program.command).toBe("ssh");
    expect(args.slice(0, 6)).toEqual(["-H", "ssh://production-vps", "exec", "-i", "-u", "cua"]);
    expect(args.slice(-2)).toEqual([CONTAINER_ID, "/usr/local/libexec/tako/agent-desktop"]);
    expect(vpsDesktop("production-vps", { containerId: CONTAINER_ID, startedAt: "2026-11-01T00:00:00Z" }, null).runId).toBe(computer.runId);
    expect(vpsDesktop("production-vps", { containerId: CONTAINER_ID, startedAt: "2026-11-01T01:00:00Z" }, null).runId).not.toBe(computer.runId);
    expect(() => vpsDesktop("production-vps", { containerId: "not a container" }, null)).toThrow(/identity/);
  });

  it("reaches this server's own Docker through its gate, with no SSH", () => {
    vi.stubEnv("TAKO_VPS_DOCKER", "local");
    vi.stubEnv("DOCKER_HOST", "unix:///run/tako-docker/docker.sock");
    try {
      const { program } = vpsDesktop(THIS_SERVER_VPS, { containerId: CONTAINER_ID }, null);
      expect([program.command, program.args[0]]).toEqual(["docker", "exec"]);
      expect(program.env.DOCKER_HOST).toBe("unix:///run/tako-docker/docker.sock");
    } finally { vi.unstubAllEnvs(); }
  });

  it("takes the picture of the first screen in one call and refuses one that arrived cut off", async () => {
    const fake = fixture();
    expect(await vpsComputerScreenshot(CONFIG, BOT_ID, fake.runner)).toEqual({ png: screenshot.toString("base64"), format: "jpeg" });
    const pictures = fake.calls.filter(({ args }) => takesPicture(args));
    expect(pictures).toHaveLength(1);
    expect(pictures[0]!.args).toEqual(expect.arrayContaining([CONTAINER_ID, "DISPLAY=:1"]));

    await expect(vpsComputerScreenshot(CONFIG, BOT_ID, fixture({ screenshotValid: false }).runner)).rejects.toThrow(/incomplete/);
    await expect(vpsComputerScreenshot(CONFIG, BOT_ID, fixture({ screenshotCaptureFails: true }).runner)).rejects.toThrow(/capture failed/);
  });

  it("shares overlapping captures of the same target", async () => {
    const fake = fixture();
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const capturing = new Promise<void>((resolve) => { entered = resolve; });
    const runner: VpsCommandRunner = async (args, options) => {
      if (takesPicture(args)) { entered(); await gate; }
      return fake.runner(args, options);
    };
    const first = vpsComputerScreenshot(CONFIG, BOT_ID, runner);
    await capturing;
    const second = vpsComputerScreenshot(CONFIG, BOT_ID, runner);
    expect(vpsLifecycleBusy()).toBe(true);
    release();
    const frames = await Promise.all([first, second]);
    expect(frames[0]).toEqual(frames[1]);
    expect(fake.calls.filter(({ args }) => takesPicture(args))).toHaveLength(1);
    expect(vpsLifecycleBusy()).toBe(false);
  });

  it("pins the capture alias and never shares its frame with a different VPS", async () => {
    const cfg: AppConfig = { vps: { sshAlias: "first-preview-vps" } };
    const fake = fixture();
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const capturing = new Promise<void>((resolve) => { entered = resolve; });
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[1] === "ssh://first-preview-vps" && takesPicture(args)) { entered(); await gate; }
      return fake.runner(args, options);
    };
    const first = vpsComputerScreenshot(cfg, BOT_ID, runner);
    await capturing;
    cfg.vps!.sshAlias = "second-preview-vps";
    await vpsComputerScreenshot(cfg, BOT_ID, runner);
    release();
    await first;
    for (const alias of ["first-preview-vps", "second-preview-vps"]) {
      expect(fake.calls.filter(({ args }) => args[1] === `ssh://${alias}` && takesPicture(args))).toHaveLength(1);
    }
  });

  it("bounds the complete slow preview, holds its lock until the picture call has ended, and recovers", async () => {
    vi.useFakeTimers();
    try {
      const fake = fixture();
      const pictures: number[] = [];
      const runner: VpsCommandRunner = async (args, options) => {
        const timeoutMs = options?.timeoutMs ?? 120_000;
        if (takesPicture(args)) {
          pictures.push(timeoutMs);
          // Like defaultRunner: time out, terminate, then wait its 6s kill grace before settling.
          await new Promise((resolve) => setTimeout(resolve, timeoutMs + 6_000));
          throw new Error("Docker-over-SSH command timed out");
        }
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        return fake.runner(args, options);
      };
      const start = Date.now();
      let settled = false;
      const first = vpsComputerScreenshot(CONFIG, BOT_ID, runner).finally(() => { settled = true; });
      const rejected = expect(first).rejects.toMatchObject({ status: 504 });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(vpsLifecycleBusy()).toBe(true);
      const joined = expect(vpsComputerScreenshot(CONFIG, BOT_ID, runner)).rejects.toMatchObject({ status: 504 });
      await vi.advanceTimersByTimeAsync(4_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await Promise.all([rejected, joined]);
      expect(Date.now() - start).toBe(35_000);
      expect(pictures).toEqual([25_000]);
      expect(vpsLifecycleBusy()).toBe(false);
      await expect(vpsComputerScreenshot(CONFIG, BOT_ID, fixture().runner)).resolves.toMatchObject({ format: "jpeg" });
    } finally { vi.useRealTimers(); }
  });

  it("shares cold status work with a capture and refreshes cache after a slow frame, not before it", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    try {
      const fake = fixture();
      const cfg: AppConfig = { vps: { sshAlias: "cache-preview-vps" } };
      let entered!: () => void;
      const capturing = new Promise<void>((resolve) => { entered = resolve; });
      let captures = 0;
      // The real defaultRunner/cache path with only the child transport replaced; no real provider is reached.
      spawnMock.mockImplementation((_command: string, args: string[]) => {
        const child = Object.assign(new EventEmitter(), {
          stdin: new Writable({ write: (_chunk, _encoding, callback) => callback() }),
          stdout: new PassThrough(), stderr: new PassThrough(),
          kill: () => true,
        });
        queueMicrotask(() => {
          void (async () => {
            const docker = boxDockerArgs(args);
            if (takesPicture(docker) && ++captures === 1) { entered(); await gate; }
            const output = await fake.runner(docker);
            child.stdout.end(output.stdout);
            child.stderr.end(output.stderr);
            child.emit("close", 0, null);
          })().catch((error: Error) => {
            child.stderr.end(error.message);
            child.emit("close", 1, null);
          });
        });
        return child;
      });
      const frame = vpsComputerScreenshot(cfg, BOT_ID);
      await capturing;
      const status = vpsComputerStatus(cfg, BOT_ID);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(fake.calls.filter(({ args }) => args[2] === "image")).toHaveLength(1);
      release();
      await expect(frame).resolves.toMatchObject({ format: "jpeg" });
      await expect(status).resolves.toMatchObject({ ready: true });
      await vpsComputerScreenshot(cfg, BOT_ID);
      expect(captures).toBe(2);
      expect(fake.calls.filter(({ args }) => args[2] === "image")).toHaveLength(1);
      await vpsComputerAction("stop", cfg, BOT_ID);
      await expect(vpsComputerScreenshot(cfg, BOT_ID)).rejects.toThrow(/stopped|running/);
      expect(captures).toBe(2);
    } finally { release(); spawnMock.mockReset(); vi.useRealTimers(); }
  });

  it("shares status-first cold inspection with other polls and a preview", async () => {
    const cfg: AppConfig = { vps: { sshAlias: "status-first-vps" } };
    const fake = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let entered!: () => void;
    const inspecting = new Promise<void>((resolve) => { entered = resolve; });
    mockTransport(async (args, options) => {
      if (args[2] === "image") { entered(); await gate; }
      return fake.runner(args, options);
    });
    const first = vpsComputerStatus(cfg, BOT_ID);
    await inspecting;
    const second = vpsComputerStatus(cfg, BOT_ID);
    const preview = vpsComputerScreenshot(cfg, BOT_ID);
    try {
      release();
      const results = await Promise.all([first, second, preview]);
      expect(results[0]).toMatchObject({ ready: true });
      expect(results[1]).toMatchObject({ ready: true });
      expect(results[2]).toMatchObject({ format: "jpeg" });
      expect(fake.calls.filter(({ args }) => args[2] === "image")).toHaveLength(1);
    } finally {
      release();
      await Promise.allSettled([first, second, preview]);
      spawnMock.mockReset();
    }
  });

  it("keeps a preview bounded when the inspection it waits for used most of its time", async () => {
    vi.useFakeTimers();
    const cfg: AppConfig = { vps: { sshAlias: "slow-shared-status-vps" } };
    const fake = fixture();
    mockTransport(async (args, options) => {
      await new Promise((resolve) => setTimeout(resolve, probes(args) ? 19_000 : 9_000));
      return fake.runner(args, options);
    });
    try {
      const status = vpsComputerStatus(cfg, BOT_ID);
      await vi.advanceTimersByTimeAsync(0);
      const preview = expect(vpsComputerScreenshot(cfg, BOT_ID)).rejects.toMatchObject({ status: 504 });
      await vi.advanceTimersByTimeAsync(35_000);
      await preview;
      expect(vpsLifecycleBusy()).toBe(false);
      await vi.advanceTimersByTimeAsync(20_000);
      expect((await status).ready).toBe(true);
      const refreshed = vpsComputerStatus(cfg, BOT_ID);
      await vi.advanceTimersByTimeAsync(55_000);
      expect((await refreshed).ready).toBe(true);
      expect(fake.calls.filter(({ args }) => args[2] === "image")).toHaveLength(2);
    } finally { spawnMock.mockReset(); vi.useRealTimers(); }
  });

  it("does not republish an old ready poll after stopping the container", async () => {
    const cfg: AppConfig = { vps: { sshAlias: "stale-status-vps" } };
    const fake = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let entered!: () => void;
    const probing = new Promise<void>((resolve) => { entered = resolve; });
    let seen = 0;
    mockTransport(async (args, options) => {
      if (probes(args) && ++seen === 1) { entered(); await gate; }
      return fake.runner(args, options);
    });
    const stale = vpsComputerStatus(cfg, BOT_ID);
    await probing;
    try {
      expect((await vpsComputerAction("stop", cfg, BOT_ID)).container).toBe("stopped");
      release();
      expect((await stale).ready).toBe(true);
      expect(await vpsComputerStatus(cfg, BOT_ID)).toMatchObject({ ready: false, container: "stopped" });
    } finally {
      release();
      await stale;
      spawnMock.mockReset();
    }
  });

  it("invalidates a late startup poll only after provisioning finishes readiness", async () => {
    const cfg: AppConfig = { vps: { sshAlias: "startup-status-vps" } };
    const fake = fixture({ container: false });
    let releaseReady!: () => void;
    const readyGate = new Promise<void>((resolve) => { releaseReady = resolve; });
    let enteredReady!: () => void;
    const readiness = new Promise<void>((resolve) => { enteredReady = resolve; });
    let releasePoll!: () => void;
    const pollGate = new Promise<void>((resolve) => { releasePoll = resolve; });
    let enteredPoll!: () => void;
    const polling = new Promise<void>((resolve) => { enteredPoll = resolve; });
    let seen = 0;
    mockTransport(async (args, options) => {
      if (probes(args)) {
        if (++seen === 1) { enteredReady(); await readyGate; }
        else if (seen === 2) { enteredPoll(); await pollGate; throw new Error("its screen did not start"); }
      }
      return fake.runner(args, options);
    });
    const provision = vpsComputerAction("provision", cfg, BOT_ID);
    await readiness;
    const stale = vpsComputerStatus(cfg, BOT_ID);
    await polling;
    try {
      releaseReady();
      expect((await provision).ready).toBe(true);
      releasePoll();
      expect((await stale).ready).toBe(false);
      expect((await vpsComputerStatus(cfg, BOT_ID)).ready).toBe(true);
    } finally {
      releaseReady();
      releasePoll();
      await Promise.allSettled([provision, stale]);
      spawnMock.mockReset();
    }
  });

  it("fails cleanly when no VPS alias is configured", async () => {
    await expect(vpsComputerAction("provision", {}, BOT_ID, fixture().runner)).rejects.toThrow(/not configured/);
  });

  it("attributes a transport failure to the link, never to a missing container", async () => {
    const fake = fixture();
    const flaky: VpsCommandRunner = async (args, options) => {
      if (args[2] === "inspect") throw new Error("ssh: connect to host production-vps port 22: Connection timed out");
      return fake.runner(args, options);
    };
    const status = await vpsComputerStatus(CONFIG, BOT_ID, flaky);
    expect(status.daemonUp).toBe(false);
    expect(status.ready).toBe(false);
    expect(status.problem).toMatch(/production-vps didn't answer in time/);

    await expect(vpsComputerAction("provision", CONFIG, BOT_ID, flaky)).rejects.toThrow(/production-vps didn't answer in time/);
    expect(fake.calls.some(({ args }) => creates(args))).toBe(false);

    const imageFlaky: VpsCommandRunner = async (args, options) => {
      if (args[2] === "image") throw new Error("kex_exchange_identification: read: Connection reset by peer");
      return fake.runner(args, options);
    };
    const imageStatus = await vpsComputerStatus(CONFIG, BOT_ID, imageFlaky);
    expect(imageStatus.daemonUp).toBe(false);
    expect(imageStatus.problem).toBe("Docker on production-vps can't be reached over SSH right now. Check that production-vps is online and Docker is running on it, then try again.");
  });

  const GATE_EOF = 'error during connect: Get "http://%2Frun%2Ftako-docker%2Fdocker.sock/v1.56/images/ghcr.io/hoangvu12/tako-desktop:v6/json": EOF';

  it("rides out a docker gate that drops the connection (EOF) twice, then answers", async () => {
    const fake = fixture();
    let drops = 0;
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "image" && drops < 2) { drops++; throw new Error(GATE_EOF); }
      return fake.runner(args, options);
    };
    const status = await vpsComputerStatus(CONFIG, BOT_ID, runner);
    expect(drops).toBe(2);
    expect(status.daemonUp).toBe(true);
    expect(status.ready).toBe(true);
  });

  it("says a docker gate that keeps dropping connections in one plain sentence, never the raw socket error", async () => {
    const fake = fixture();
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "image") throw new Error(GATE_EOF);
      return fake.runner(args, options);
    };
    const status = await vpsComputerStatus(CONFIG, BOT_ID, runner);
    expect(status.daemonUp).toBe(false);
    expect(status.problem).not.toMatch(/%2F|docker\.sock|EOF|error during connect/);
    expect(status.problem).toMatch(/^Docker on production-vps can't be reached/);
  });

  it.each(["image", "inspect"])("recovers one transient %s inspection failure without recreating the computer", async (command) => {
    const fake = fixture();
    let attempts = 0;
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === command && ++attempts === 1) throw new Error("Docker-over-SSH command timed out");
      return fake.runner(args, options);
    };
    expect((await vpsComputerAction("provision", CONFIG, BOT_ID, runner)).ready).toBe(true);
    expect(attempts).toBe(2);
    expect(fake.calls.every(({ args }) => ["image", "inspect", "exec"].includes(args[2]!))).toBe(true);
  });

  it("bounds inspection retries and never replays a failed lifecycle command", async () => {
    const unavailable = vi.fn(async () => { throw new Error("Docker-over-SSH command timed out"); });
    const status = await vpsComputerStatus(CONFIG, BOT_ID, unavailable);
    expect(unavailable).toHaveBeenCalledTimes(6);
    expect(status).toMatchObject({ ready: false, daemonUp: false });
    expect(status.problem).toContain("Check that it is online");

    const fake = fixture({ running: false });
    let starts = 0;
    const runner: VpsCommandRunner = async (args, options) => {
      if (args[2] === "start") { starts++; throw new Error("Docker-over-SSH command timed out"); }
      return fake.runner(args, options);
    };
    await expect(vpsComputerAction("start", CONFIG, BOT_ID, runner)).rejects.toThrow("timed out");
    expect(starts).toBe(1);
  });

  it.each(["Permission denied (publickey)", "Host key verification failed", "No such image"])(
    "does not retry non-transient inspection errors: %s", async (message) => {
      const fake = fixture();
      let attempts = 0;
      const runner: VpsCommandRunner = async (args, options) => {
        if (args[2] === "image") { attempts++; throw new Error(message); }
        return fake.runner(args, options);
      };
      expect((await vpsComputerStatus(CONFIG, BOT_ID, runner)).ready).toBe(false);
      expect(attempts).toBe(1);
    },
  );

  it("never swaps or wakes a computer that has no home volume, says a new one is needed, and makes it once that one is removed", async () => {
    const old = fixture({ keepsFiles: false, running: false });
    expect(await vpsComputerStatus(CONFIG, BOT_ID, old.runner)).toMatchObject({ outdated: false, keepsFiles: false, problem: expect.stringMatching(/older image.*a new one is needed.*files stay/) });
    for (const action of ["provision", "update"] as const) await vpsComputerAction(action, CONFIG, BOT_ID, old.runner).catch(() => {});
    await expect(vpsComputerAction("provision", CONFIG, BOT_ID, old.runner)).rejects.toThrow(/a new one is needed/);
    expect(old.calls.some(({ args }) => ["rename", "rm", "run", "start", "stop"].includes(args[2]!))).toBe(false);

    expect((await vpsComputerAction("remove", CONFIG, BOT_ID, old.runner)).container).toBe("missing");
    await vpsComputerAction("provision", CONFIG, BOT_ID, old.runner);
    expect(old.calls.filter(({ args }) => creates(args))).toHaveLength(1);
  });

  it("never removes a container Tako did not create", async () => {
    const unowned = fixture({ managed: false });
    await expect(vpsComputerAction("remove", CONFIG, BOT_ID, unowned.runner)).rejects.toThrow(/did not create/);
    expect(unowned.calls.some(({ args }) => args[2] === "rm")).toBe(false);

    const foreign = fixture({ environmentId: "11111111-2222-4333-8444-555555555555" });
    expect((await vpsComputerStatus(CONFIG, BOT_ID, foreign.runner)).managed).toBe(false);
    await expect(vpsComputerAction("remove", CONFIG, BOT_ID, foreign.runner)).rejects.toThrow(/did not create/);
    expect(foreign.calls.some(({ args }) => args[2] === "rm")).toBe(false);

    const absent = fixture({ container: false });
    const afterMissing = await vpsComputerAction("remove", CONFIG, BOT_ID, absent.runner);
    expect(afterMissing.container).toBe("missing");
    expect(absent.calls.some(({ args }) => args[2] === "rm")).toBe(false);
  });

  it("says why the desktop did not start", async () => {
    const status = await vpsComputerStatus(CONFIG, BOT_ID, fixture({ desktopProbeFails: true }).runner);
    expect(status).toMatchObject({ desktopReady: false, problem: "The VPS desktop failed to start: its screen did not start" });
  });

  it("provisions a stopped desktop with one waiting check, then reuses it for a fresh status", async () => {
    vi.useFakeTimers();
    try {
      const fake = fixture({ running: false });
      const runner: VpsCommandRunner = async (args, options) => {
        if (probes(args)) await new Promise(resolve => setTimeout(resolve, 2_000));
        return fake.runner(args, options);
      };
      const startedAt = Date.now();
      let readyAt = Infinity;
      const pending = vpsComputerAction("provision", CONFIG, BOT_ID, runner).then(status => { readyAt = Date.now(); return status; });
      await vi.advanceTimersByTimeAsync(2_000);
      expect((await pending).ready).toBe(true);
      expect(readyAt - startedAt).toBe(2_000);
      expect((await vpsComputerStatus(CONFIG, BOT_ID, runner, { fresh: true })).ready).toBe(true);
      expect((await inspectVpsForAuto(CONFIG, BOT_ID, runner)).ready).toBe(true);
      const afterStart = fake.calls.slice(fake.calls.findIndex(({ args }) => args[2] === "start") + 1);
      const execs = afterStart.filter(({ args }) => args[2] === "exec");
      expect(execs).toHaveLength(1);
      expect(execs[0]?.args).toEqual(["-H", "ssh://production-vps", ...desktopProbeOn(CONTAINER_ID, 3_000)]);
      expect(afterStart.filter(({ args }) => args[2] === "inspect")).toHaveLength(4);
    } finally { vi.useRealTimers(); }
  });

  it.each([false, true])("ends readiness with the real stopped status when the container dies during the wait (probe passes: %s)", async probePasses => {
    vi.useFakeTimers();
    try {
      const fake = fixture({ running: false });
      let waits = 0;
      const runner: VpsCommandRunner = async (args, options) => {
        if (probes(args)) {
          waits++;
          await new Promise(resolve => setTimeout(resolve, 3_000));
          fake.state.running = false;
          if (!probePasses) throw new Error("container is not running");
        }
        return fake.runner(args, options);
      };
      const pending = vpsComputerAction("provision", CONFIG, BOT_ID, runner);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await pending).toMatchObject({ ready: false, desktopReady: false, container: "stopped", problem: "The Tako VPS container is stopped" });
      expect(waits).toBe(1);
    } finally { vi.useRealTimers(); }
  });

  it("rechecks a restarted container instead of reusing its previous boot verification", async () => {
    const fake = fixture({ running: false });
    await vpsComputerAction("provision", CONFIG, BOT_ID, fake.runner);
    fake.state.startedAt = new Date(++fixtureBootMs).toISOString();
    const before = fake.calls.length;
    expect((await vpsComputerStatus(CONFIG, BOT_ID, fake.runner, { fresh: true })).ready).toBe(true);
    expect(fake.calls.slice(before).filter(({ args }) => probes(args))).toHaveLength(1);
  });

  it("opens a viewer right after a wake without repeating the desktop probe, and probes again once stale", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const fake = fixture();
      const checks = () => fake.calls.filter(({ args }) => probes(args)).length;
      expect((await vpsComputerStatus(CONFIG, BOT_ID, fake.runner)).ready).toBe(true);
      expect(checks()).toBe(1);
      const status = await vpsComputerStatus(CONFIG, BOT_ID, fake.runner);
      expect(status.ready).toBe(true);
      expect(checks()).toBe(1);
      await vpsComputerJoin(CONFIG, BOT_ID, fake.runner, true).catch(() => {});
      expect(checks()).toBe(1);
      vi.setSystemTime(Date.now() + 10_001);
      await vpsComputerJoin(CONFIG, BOT_ID, fake.runner, true).catch(() => {});
      expect(checks()).toBe(2);
    } finally { closeAllVpsDesktopTunnels(); vi.useRealTimers(); }
  });

  it("bounds readiness checks including slow desktop failures", async () => {
    vi.useFakeTimers();
    try {
      const fake = fixture({ container: false });
      const desktopTimeouts: number[] = [];
      const runner: VpsCommandRunner = async (args, options) => {
        if (probes(args)) {
          const timeoutMs = options?.timeoutMs ?? 120_000;
          desktopTimeouts.push(timeoutMs);
          await new Promise((resolve) => setTimeout(resolve, timeoutMs + 6_000));
          throw new Error("Docker-over-SSH command timed out");
        }
        return fake.runner(args, options);
      };
      const startedAt = Date.now();
      let finishedAt = Infinity;
      const pending = vpsComputerAction("provision", CONFIG, BOT_ID, runner).then((status) => {
        finishedAt = Date.now();
        return status;
      });
      await vi.advanceTimersByTimeAsync(120_000);
      expect((await pending).ready).toBe(false);
      expect(finishedAt - startedAt).toBeLessThanOrEqual(60_000);
      expect(desktopTimeouts.length).toBeGreaterThan(1);
      expect(desktopTimeouts.every(timeout => timeout <= 4_000)).toBe(true);
      expect(vpsLifecycleBusy()).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it.each(["stop", "remove"] as const)("fails %s fast instead of queueing behind a long provision and drains the lock", async (action) => {
    vi.useFakeTimers();
    try {
      let releasePull!: () => void;
      const pullGate = new Promise<void>((resolve) => {
        releasePull = resolve;
      });
      const fake = fixture({ image: false, container: false });
      const slowRunner: VpsCommandRunner = async (args, options) => {
        if (args[2] === "pull") await pullGate;
        return fake.runner(args, options);
      };
      const first = vpsComputerAction("provision", CONFIG, BOT_ID, slowRunner);
      await vi.advanceTimersByTimeAsync(0);
      const second = vpsComputerAction(action, CONFIG, BOT_ID, slowRunner);
      const rejection = expect(second).rejects.toThrow(/being prepared/);
      await vi.advanceTimersByTimeAsync(5_000);
      await rejection;

      releasePull();
      await vi.advanceTimersByTimeAsync(10_000);
      const status = await first;
      expect(status.ready).toBe(true);
      expect(vpsLifecycleBusy()).toBe(false);
      expect((await inspectVpsForAuto(CONFIG, BOT_ID, fake.runner)).ready).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts the VPS for explicit Cloud, for opted-in Auto, and for every unattended run", () => {
    expect(vpsStartsForTurn({ wants: "cloud" })).toBe(true);
    expect(vpsStartsForTurn({ wants: undefined })).toBe(false);
    expect(vpsStartsForTurn({ wants: undefined, autoStartVps: true })).toBe(true);
    expect(vpsStartsForTurn({ wants: undefined, automationSource: "schedule" })).toBe(true);
    expect(vpsStartsForTurn({ wants: undefined, automationSource: "manual" })).toBe(true);
    expect(vpsStartsForTurn({ wants: "local", automationSource: "schedule" })).toBe(false);
    expect(vpsStartsForTurn({ wants: "off", autoStartVps: true })).toBe(false);
  });

  it("names the one way on that fits what Auto's VPS check found", () => {
    const connection = "Check the VPS connection in Settings → Computer.";
    expect(vpsUnavailableHint({ reachable: true })).toBe("To wake it, set where this bot works to Cloud desktop in its settings.");
    expect(vpsUnavailableHint({ reachable: false })).toBe(connection);
    expect(vpsUnavailableHint({ autoStartVps: true, reachable: true })).toBe(connection);
    expect(vpsUnavailableHint({ autoStartVps: true })).toBe(connection);
    expect(vpsUnavailableHint({})).toBe("");
    expect(vpsUnavailableHint({ automationSource: "schedule" })).toMatch(/^This scheduled run tried to start the VPS computer/);
  });
});

// A real loopback listener stands in for SSH; no host or remote daemon is used.
describe("remote desktop tunnel ownership", () => {
  async function openFixture() {
    let server: Server | undefined;
    const child = Object.assign(new EventEmitter(), {
      exitCode: null as number | null, killed: false, stderr: new PassThrough(),
      kill: vi.fn(() => { child.killed = true; server?.close(); child.emit("close", 0); return true; }),
    });
    spawnMock.mockImplementation((_binary, args: string[]) => {
      const port = Number(args[args.indexOf("-L") + 1].split(":")[1]);
      server = createServer(socket => socket.end()).listen(port, "127.0.0.1");
      return child;
    });
    const runner = fixture().runner;
    try {
      await vpsComputerJoin(CONFIG, BOT_ID, runner, true);
      return { child, runner };
    } catch (error) { child.kill(); throw error; }
  }

  it("retains multiple tabs, survives reconnect, then reclaims the idle tunnel", async () => {
    const { child } = await openFixture();
    try {
      const connection = vpsDesktopConnection(BOT_ID)!;
      expect(connection.password).toBeTruthy();
      const first = connection.retain();
      const second = connection.retain();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      first(); first();
      await vi.advanceTimersByTimeAsync(30_001);
      expect(child.killed).toBe(false);
      second();
      await vi.advanceTimersByTimeAsync(15_000);
      const reconnected = connection.retain();
      await vi.advanceTimersByTimeAsync(30_001);
      expect(connection.live()).toBe(true);
      reconnected();
      await vi.advanceTimersByTimeAsync(30_001);
      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(connection.live()).toBe(false);
      expect(vpsDesktopConnection(BOT_ID)).toBeUndefined();
    } finally { closeAllVpsDesktopTunnels(); vi.useRealTimers(); }
  });

  it("does not close a native owner's tunnel when a remote tab leaves", async () => {
    const { child, runner } = await openFixture();
    try {
      const release = vpsDesktopConnection(BOT_ID)!.retain();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const native = await vpsComputerJoin(CONFIG, BOT_ID, runner);
      expect(native.joinUrl).toMatch(/^http:\/\/127\.0\.0\.1:/);
      release();
      await vi.advanceTimersByTimeAsync(30_001);
      expect(child.killed).toBe(false);
      closeAllVpsDesktopTunnels();
      expect(child.kill).toHaveBeenCalledTimes(1);
    } finally { closeAllVpsDesktopTunnels(); vi.useRealTimers(); }
  });
  it("keeps remote tabs connected when the native viewer closes", async () => {
    const { child, runner } = await openFixture();
    try {
      const release = vpsDesktopConnection(BOT_ID)!.retain();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await vpsComputerJoin(CONFIG, BOT_ID, runner);
      expect(closeVpsDesktopTunnel(BOT_ID)).toEqual({ closed: false });
      expect(child.killed).toBe(false);
      release();
      await vi.advanceTimersByTimeAsync(30_001);
      expect(child.kill).toHaveBeenCalledTimes(1);
    } finally { closeAllVpsDesktopTunnels(); vi.useRealTimers(); }
  });
});

describe("independent screen transport", () => {
  it("keeps the program and the picture on the bot's own screen", async () => {
    const target = independentScreenTarget("screen-bot", 21);
    const screen = { containerId: CONTAINER_ID, target };
    const own = ["DISPLAY=:21", `XDG_RUNTIME_DIR=${target.runtimeDir}`, `DBUS_SESSION_BUS_ADDRESS=unix:path=${target.runtimeDir}/bus`];
    const computer = vpsDesktop("production-vps", { containerId: CONTAINER_ID }, null, screen);
    expect(boxDockerArgs(computer.program.args)).toEqual(expect.arrayContaining(own));
    const nextHolder = { containerId: CONTAINER_ID, target: independentScreenTarget("screen-bot", 21) };
    expect(vpsDesktop("production-vps", { containerId: CONTAINER_ID }, null, nextHolder).runId).not.toBe(computer.runId);
    const fake = fixture();
    await vpsComputerScreenshot(CONFIG, BOT_ID, fake.runner, screen);
    expect(fake.calls.find(({ args }) => takesPicture(args))!.args).toEqual(expect.arrayContaining(own));
  });

  it("refuses a screen bound to a replaced container before capture", async () => {
    const fake = fixture();
    await expect(vpsComputerScreenshot(CONFIG, BOT_ID, fake.runner, { containerId: "c".repeat(64), target: independentScreenTarget("screen-bot", 2) })).rejects.toMatchObject({ status: 409 });
    expect(fake.calls.some(({ args }) => takesPicture(args))).toBe(false);
  });
});

it("refreshes a cached awake status when an out-of-band stop is discovered on viewer join", async () => {
  const fake = fixture();
  const cfg = { vps: { sshAlias: "external-stop-fixture" } };
  mockTransport(fake.runner);
  try {
    await expect(vpsComputerStatus(cfg, BOT_ID)).resolves.toMatchObject({ ready: true });
    fake.state.running = false;
    await expect(vpsComputerStatus(cfg, BOT_ID)).resolves.toMatchObject({ ready: true });
    await expect(vpsComputerJoin(cfg, BOT_ID)).rejects.toMatchObject({ status: 409 });
    await expect(vpsComputerStatus(cfg, BOT_ID)).resolves.toMatchObject({ ready: false, container: "stopped" });
    expect(fake.calls.some(({ args }) => args.includes("start") || args.includes("run"))).toBe(false);
  } finally { spawnMock.mockReset(); }
});

it("reports the container boot identity even when an external restart retains its Docker id", async () => {
  const first = "2026-11-07T10:00:00.123456789Z";
  const second = "2026-11-07T10:01:00.123456789Z";
  const fake = fixture({ startedAt: first });
  const before = await vpsComputerStatus(CONFIG, BOT_ID, fake.runner);
  fake.state.startedAt = second;
  const after = await vpsComputerStatus(CONFIG, BOT_ID, fake.runner);
  expect(before.container_id).toBe(after.container_id);
  expect(before.container_started_at).toBe(first);
  expect(after.container_started_at).toBe(second);
});

it.each([undefined, "", "not-a-date", "2026-02-30T10:00:00Z", "2026-11-07T10:00:00+05:30", "x".repeat(10000)])("omits an invalid container start timestamp %#", async startedAt => {
  const fake = fixture({ startedAt });
  fake.state.startedAt = startedAt;
  expect((await vpsComputerStatus(CONFIG, BOT_ID, fake.runner)).container_started_at).toBeUndefined();
});

it("coalesces fresh boot inspection and replaces a stale awake cache before screen selection", async () => {
  const fake = fixture({ startedAt: "2026-11-07T10:00:00Z" });
  const cfg = { vps: { sshAlias: "fresh-boot-fixture" } };
  mockTransport(fake.runner);
  try {
    expect((await vpsComputerStatus(cfg, BOT_ID)).container_started_at).toBe("2026-11-07T10:00:00Z");
    fake.state.startedAt = "2026-11-07T10:01:00Z";
    expect((await vpsComputerStatus(cfg, BOT_ID)).container_started_at).toBe("2026-11-07T10:00:00Z");
    const before = fake.calls.filter(({ args }) => args[2] === "image").length;
    const receipts = await Promise.all([vpsComputerStatus(cfg, BOT_ID, undefined, { fresh: true }), vpsComputerStatus(cfg, BOT_ID, undefined, { fresh: true })]);
    expect(receipts.every(status => status.container_started_at === "2026-11-07T10:01:00Z")).toBe(true);
    expect(fake.calls.filter(({ args }) => args[2] === "image").length - before).toBe(1);
    expect((await vpsComputerStatus(cfg, BOT_ID)).container_started_at).toBe("2026-11-07T10:01:00Z");
  } finally { spawnMock.mockReset(); }
});
