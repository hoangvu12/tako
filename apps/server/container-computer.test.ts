import { describe, expect, it } from "vite-plus/test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BOT_DESKTOP_IMAGE, BOT_DESKTOP_LABEL, BOT_DESKTOP_VERSION } from "../../packages/shared/bot-desktop.ts";
import { dockerSecurityIsHardened } from "./bot-desktop.ts";
import { desktopPictureOn, desktopProbeOn } from "./computers/virtual/virtual-screen.ts";
import {
  CONTAINER,
  MANAGED_LABEL,
  TARGET_LABEL,
  VM_WORKSPACE_DIR,
  VM_WORKSPACE_GUEST,
  WORKSPACE_LABEL,
  containerComputerAction,
  containerComputerFrame,
  containerComputerScreenshot,
  containerComputerStatus,
  containerRuntimeStatus,
  containerRunArgs,
  localVmRecreatableOnDemand,
  localVmResumable,
  localVmWorkspaceExists,
  perBotLocalVmTarget,
  podmanSecurityIsHardened,
  SHARED_LOCAL_VM_TARGET,
  setupCommands,
  type CommandRunner,
  type LocalVmTarget,
  autoLocalVmAttachable,
} from "./container-computer.ts";
import { PIDS_LIMIT } from "./container-limits.ts";

function runner(responses: Record<string, string | Error>) {
  const calls: string[] = [];
  const run: CommandRunner = async (command, args) => {
    const key = [command, ...args].join(" ");
    calls.push(key);
    const response = responses[key];
    if (response instanceof Error || response === undefined) {
      throw response ?? new Error(`unexpected command: ${key}`);
    }
    return { stdout: response };
  };
  return { calls, run };
}

it("recognizes only a durable VM workspace directory as prior provisioning evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "dusk-vm-workspace-"));
  const target = { ...perBotLocalVmTarget("workspace-fixture"), workspaceDir: join(root, "workspace") };
  try {
    expect(localVmWorkspaceExists(target)).toBe(false);
    writeFileSync(target.workspaceDir, "not a directory");
    expect(localVmWorkspaceExists(target)).toBe(false);
    rmSync(target.workspaceDir);
    mkdirSync(target.workspaceDir);
    expect(localVmWorkspaceExists(target)).toBe(true);
    const link = join(root, "linked-workspace");
    symlinkSync(target.workspaceDir, link, "junction");
    expect(localVmWorkspaceExists({ ...target, workspaceDir: link })).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const probeOf = (runtime: string, name: string) => [runtime, ...desktopProbeOn(name)].join(" ");
const pictureOf = (runtime: string, name: string) => [runtime, ...desktopPictureOn(name, undefined)].join(" ");
const picture = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(600), Buffer.from([0xff, 0xd9])]).toString("base64");
const preparedLabels: Record<string, string> = { [BOT_DESKTOP_LABEL]: BOT_DESKTOP_VERSION };
const olderLabels: Record<string, string> = { [BOT_DESKTOP_LABEL]: "6" };
const preparedImageInspect = () => JSON.stringify([{ Id: "sha256:managed-image-id", Config: { Labels: preparedLabels } }]);
const linuxDocker = {
  "/usr/bin/which docker": "docker\n",
  "/usr/bin/which podman": new Error("missing"),
  "docker info --format {{.ServerVersion}}": "29\n",
  [`docker image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
};

function appleImageVariant(labels: Record<string, string> | undefined, architecture = "arm64", os = "linux") {
  return { platform: { os, architecture }, config: { config: { Labels: labels } } };
}

function appleImageInspect(variants: unknown[]) {
  return JSON.stringify([{
    configuration: { name: BOT_DESKTOP_IMAGE, descriptor: { digest: "sha256:managed-image-id" } },
    variants,
  }]);
}

const appleRuntime = {
  "/usr/bin/which docker": new Error("missing"),
  "/usr/bin/which podman": new Error("missing"),
  "/usr/bin/which container": "container\n",
  "container system status": "running\n",
};

describe("Apple container image inspection", () => {
  it("reads the Linux ARM64 variant", async () => {
    const fake = runner({
      ...appleRuntime,
      [`container image inspect ${BOT_DESKTOP_IMAGE}`]: appleImageInspect([
        appleImageVariant({}, "amd64"), appleImageVariant(preparedLabels),
      ]),
      [`container inspect ${CONTAINER}`]: new Error("missing container"),
    });
    const status = await containerComputerStatus(fake.run, "darwin");
    expect(status.image).toBe(true);
    expect(localVmRecreatableOnDemand(status)).toBe(true);
  });

  it.each([[], [appleImageVariant(preparedLabels), appleImageVariant(preparedLabels)]])(
    "does not let root labels override missing or ambiguous ARM64 variants: %j", async (...variants) => {
      const image = JSON.parse(appleImageInspect(variants));
      image[0].Config = { Labels: preparedLabels };
      image[0].configuration.labels = preparedLabels;
      const fake = runner({
        ...appleRuntime,
        [`container image inspect ${BOT_DESKTOP_IMAGE}`]: JSON.stringify(image),
        [`container inspect ${CONTAINER}`]: new Error("missing container"),
      });
      const status = await containerComputerStatus(fake.run, "darwin");
      expect(status.image).toBe(false);
      expect(localVmRecreatableOnDemand(status)).toBe(false);
    },
  );

  it.each([
    ["missing labels", [appleImageVariant(undefined)]],
    ["unlabelled ARM64 despite valid AMD64", [appleImageVariant(preparedLabels, "amd64"), appleImageVariant({})]],
    ["wrong OS", [appleImageVariant(preparedLabels, "arm64", "windows")]],
    ["wrong architecture", [appleImageVariant(preparedLabels, "amd64")]],
    ["ambiguous ARM64 variants", [appleImageVariant(preparedLabels), appleImageVariant(preparedLabels)]],
    ["missing variants", []],
    ["an older desktop", [appleImageVariant(olderLabels)]],
    ["malformed variant", [null]],
  ])("rejects %s without authorizing recreation", async (_name, variants) => {
    const fake = runner({
      ...appleRuntime,
      [`container image inspect ${BOT_DESKTOP_IMAGE}`]: appleImageInspect(variants as unknown[]),
      [`container inspect ${CONTAINER}`]: new Error("missing container"),
    });
    const status = await containerComputerStatus(fake.run, "darwin");
    expect(status.image).toBe(false);
    expect(localVmRecreatableOnDemand(status)).toBe(false);
  });
});

it.each(["container", "docker", "podman"] as const)("downloads the desktop with %s's own command", async runtime => {
  const wanted = runtime === "container" ? `image pull ${BOT_DESKTOP_IMAGE}` : `pull ${BOT_DESKTOP_IMAGE}`;
  let prepared = false;
  const run: CommandRunner = async (command, args) => {
    if (command === "/usr/bin/which") {
      if (args[0] === runtime) return { stdout: runtime };
      throw new Error("missing executable");
    }
    if (command !== runtime) throw new Error("unexpected runtime");
    if (args[0] === "info" || args.join(" ") === "system status") return { stdout: "running" };
    if (args.slice(0, 2).join(" ") === "image inspect" && prepared) {
      return { stdout: runtime === "container" ? appleImageInspect([appleImageVariant(preparedLabels)]) : preparedImageInspect() };
    }
    if (args.join(" ") !== wanted) throw new Error(`not there: ${args.join(" ")}`);
    prepared = true;
    return { stdout: "pulled" };
  };
  expect((await containerComputerStatus(run, "darwin")).problem).toBe("Download the desktop first");
  expect((await containerComputerAction("pull", run, "darwin")).image).toBe(true);
});

function readyInspect(overrides: Record<string, unknown> = {}) {
  return JSON.stringify([
    {
      Config: {
        Labels: { [MANAGED_LABEL]: "1", [WORKSPACE_LABEL]: "1", ...preparedLabels },
        Env: ["VNC_PW=secret123"],
      },
      State: { Running: true },
      // Unprivileged, private IPC/cgroup namespaces, no devices.
      HostConfig: {
        Memory: 4 * 1024 * 1024 * 1024,
        MemorySwap: 4 * 1024 * 1024 * 1024,
        NanoCpus: 2_000_000_000,
        PidsLimit: 512,
        CapDrop: ["ALL"],
        CapAdd: ["CAP_SETUID", "CAP_SETGID"],
        Privileged: false,
        IpcMode: "private",
        CgroupnsMode: "private",
        ShmSize: 512 * 1024 * 1024,
        RestartPolicy: { Name: "no", MaximumRetryCount: 0 },
        PortBindings: { "6901/tcp": [{ HostIp: "127.0.0.1" }] },
      },
      Mounts: [
        {
          Type: "bind",
          Source: VM_WORKSPACE_DIR,
          Destination: VM_WORKSPACE_GUEST,
          RW: true,
        },
      ],
      ...overrides,
    },
  ]);
}

function perBotReadyInspect(botId: string, viewerPort: number, targetLabel?: string) {
  const target = perBotLocalVmTarget(botId);
  const detail = JSON.parse(readyInspect())[0];
  detail.Config.Labels[TARGET_LABEL] = targetLabel ?? target.label;
  detail.Mounts[0].Source = target.workspaceDir;
  detail.HostConfig.PortBindings["6901/tcp"][0].HostPort = String(viewerPort);
  detail.NetworkSettings = {
    Ports: { "6901/tcp": [{ HostIp: "127.0.0.1", HostPort: String(viewerPort) }] },
  };
  return JSON.stringify([detail]);
}

describe("containerComputerStatus", () => {
  it("prefers the supported Podman image store when Docker is also healthy on Windows", async () => {
    const fake = runner({
      "where.exe podman": "C:\\Program Files\\RedHat\\Podman\\podman.exe\n",
      "where.exe docker": "C:\\Program Files\\Docker\\docker.exe\n",
      "podman info --format json": '{"host":{"arch":"amd64"}}\n',
      "docker info --format {{.ServerVersion}}": "29.0.0\n",
    });

    const status = await containerRuntimeStatus(fake.run, "win32");

    expect(status).toEqual({
      runtime: "podman",
      available: ["podman", "docker"],
      daemonUp: true,
    });
  });

  it.each(["exact", "older", "extra-effective", "extra-bounding"])(
    "checks Podman-on-Windows readiness with %s capabilities and a WSL-translated durable mount", async (caps) => {
    const derived = perBotLocalVmTarget("bot-win");
    const target: LocalVmTarget = {
      ...derived,
      workspaceDir: "C:\\Users\\light\\.duskbot\\vm-homes\\win-target",
    };
    const detail = JSON.parse(perBotReadyInspect("bot-win", 41629))[0];
    detail.Mounts[0].Source = "/mnt/c/Users/light/.duskbot/vm-homes/win-target";
    detail.HostConfig = {
      ...detail.HostConfig,
      CapDrop: ["CAP_CHOWN", "CAP_DAC_OVERRIDE"],
      CapAdd: [],
      PidMode: "private",
      UTSMode: "private",
      CgroupnsMode: null,
    };
    detail.EffectiveCaps = ["CAP_SETGID", "CAP_SETUID"];
    detail.BoundingCaps = ["CAP_SETGID", "CAP_SETUID"];
    if (caps === "older") for (const set of [detail.EffectiveCaps, detail.BoundingCaps]) set.push("CAP_SYS_CHROOT");
    if (caps === "extra-effective") detail.EffectiveCaps.push("CAP_SYS_ADMIN");
    if (caps === "extra-bounding") detail.BoundingCaps.push("CAP_SYS_ADMIN");
    const fake = runner({
      "where.exe podman": "C:\\Program Files\\RedHat\\Podman\\podman.exe\n",
      "where.exe docker": new Error("missing"),
      "podman info --format json": '{"host":{"arch":"amd64"}}\n',
      [`podman image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
      [`podman inspect ${target.containerName}`]: JSON.stringify([detail]),
      [probeOf("podman", target.containerName)]: "",
    });

    const status = await containerComputerStatus(fake.run, "win32", target);
    if (caps !== "exact") {
      expect(status).toMatchObject({ security: "unsafe", ready: false });
      expect(status.problem).toContain("recreate");
      expect(localVmRecreatableOnDemand(status)).toBe(false);
      expect(fake.calls.some((call) => call.startsWith("podman exec "))).toBe(false);
      expect(fake.calls.some((call) => /^podman (run|rm|start|stop) /.test(call))).toBe(false);
      return;
    }

    expect(status).toMatchObject({
      runtime: "podman",
      security: "hardened",
      persistence: "durable",
      network: "loopback",
      ready: true,
    });
  });

  it("rejects extra effective or bounding capabilities in Podman inspect output", () => {
    const config = {
      Memory: 4 * 1024 * 1024 * 1024,
      MemorySwap: 4 * 1024 * 1024 * 1024,
      NanoCpus: 2_000_000_000,
      PidsLimit: 512,
      CapDrop: ["CAP_CHOWN"],
      CapAdd: [],
      Privileged: false,
      PidMode: "private",
      IpcMode: "private",
      UTSMode: "private",
      ShmSize: 512 * 1024 * 1024,
      Devices: [],
      DeviceRequests: null,
      SecurityOpt: [],
      UsernsMode: "",
      CgroupnsMode: undefined,
      OomKillDisable: false,
      AutoRemove: false,
      RestartPolicy: { Name: "no", MaximumRetryCount: 0 },
    };
    const caps = ["CAP_SETGID", "CAP_SETUID"];
    expect(podmanSecurityIsHardened(config, caps, caps)).toBe(true);
    expect(podmanSecurityIsHardened(config, ["CAP_SETGID"], ["CAP_SETGID"])).toBe(false);
    for (const mode of ["private", "keep-id:uid=1000,gid=1000", "host", "container:other", "keep-id:uid=0,gid=0", "auto"]) {
      expect(podmanSecurityIsHardened({ ...config, UsernsMode: mode }, caps, caps)).toBe(mode === "private" || mode === "keep-id:uid=1000,gid=1000");
    }
    expect(podmanSecurityIsHardened(config, ["CAP_NET_RAW", ...caps], caps)).toBe(false);
    expect(podmanSecurityIsHardened(config, caps, ["CAP_NET_RAW", ...caps])).toBe(false);
  });

  it.each([
    { Memory: 1024 ** 3, MemorySwap: 2 * 1024 ** 3, NanoCpus: 4_000_000_000, PidsLimit: 1024, ShmSize: 1024 ** 3, OomKillDisable: true },
    { Memory: 0, MemorySwap: -1, NanoCpus: 0, PidsLimit: -1, ShmSize: 64 * 1024 ** 2, OomKillDisable: null },
  ])("accepts operator-selected resources in the shared isolation check: %j", (resources) => {
    const config = { ...JSON.parse(readyInspect())[0].HostConfig, ...resources };
    expect(dockerSecurityIsHardened(config)).toBe(true);
    expect(podmanSecurityIsHardened(config, ["CAP_SETGID", "CAP_SETUID"], ["CAP_SETGID", "CAP_SETUID"])).toBe(true);
  });

  it.each(["always", "on-failure", "unless-stopped"])("keeps Local VM lifecycle under app control with restart policy %s", (restartPolicy) => {
    const config = JSON.parse(readyInspect())[0].HostConfig;
    config.RestartPolicy.Name = restartPolicy;
    expect(dockerSecurityIsHardened(config)).toBe(false);
  });

  it("keeps per-bot identities, workspaces, and ephemeral viewer ports separate", async () => {
    const target = perBotLocalVmTarget("bot-a");
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${target.containerName}`]: perBotReadyInspect("bot-a", 49152),
      [probeOf("docker", target.containerName)]: "",
    });

    const status = await containerComputerStatus(fake.run, "linux", target);

    expect(status).toMatchObject({
      container_name: target.containerName,
      target_key: target.key,
      workspace_path: target.workspaceDir,
      viewer_port: 49152,
      managed: true,
      persistence: "durable",
      ready: true,
    });
    expect(status.viewer_url).toContain("http://127.0.0.1:49152/vnc.html");
  });

  it("refuses a per-bot container carrying another target's label", async () => {
    const target = perBotLocalVmTarget("bot-a");
    const other = perBotLocalVmTarget("bot-b");
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${target.containerName}`]: perBotReadyInspect("bot-a", 49152, other.label),
    });

    const status = await containerComputerStatus(fake.run, "linux", target);

    expect(status.managed).toBe(false);
    expect(status.ready).toBe(false);
    expect(status.problem).toContain("not created by Tako");
  });

  it("prefers a running runtime over an earlier installed but stopped one", async () => {
    const fake = runner({
      "/usr/bin/which docker": "docker\n",
      "/usr/bin/which podman": "podman\n",
      "docker info --format {{.ServerVersion}}": new Error("daemon stopped"),
      "podman info --format json": '{"host":{"arch":"amd64"}}\n',
      [`podman image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
      [`podman inspect ${CONTAINER}`]: JSON.stringify([
        {
          State: { Running: false },
          HostConfig: { PortBindings: { "6901/tcp": [{ HostIp: "127.0.0.1" }] } },
        },
      ]),
    });

    const status = await containerComputerStatus(fake.run, "linux");

    expect(status.runtime).toBe("podman");
    expect(status.available).toEqual(["docker", "podman"]);
    expect(status.daemonUp).toBe(true);
    expect(status.image).toBe(true);
    expect(status.container).toBe("stopped");
    expect(status.network).toBe("loopback");
  });

  it("uses Apple container's actual system and inspect commands", async () => {
    const fake = runner({
      "/usr/bin/which docker": new Error("missing"),
      "/usr/bin/which podman": new Error("missing"),
      "/usr/bin/which container": "container\n",
      "container system status": "running\n",
      [`container image inspect ${BOT_DESKTOP_IMAGE}`]: appleImageInspect([appleImageVariant(preparedLabels)]),
      [`container inspect ${CONTAINER}`]: JSON.stringify([
        {
          configuration: {
            resources: { cpus: 2, memoryInBytes: 4 * 1024 * 1024 * 1024 },
            publishedPorts: [{ hostAddress: "127.0.0.1", containerPort: 6901 }],
            labels: { [MANAGED_LABEL]: "1", [WORKSPACE_LABEL]: "1", ...preparedLabels },
            mounts: [{ source: VM_WORKSPACE_DIR, destination: VM_WORKSPACE_GUEST, options: [] }],
          },
          status: { state: "running" },
        },
      ]),
    });

    const status = await containerComputerStatus(fake.run, "darwin");

    expect(status.runtime).toBe("container");
    expect(status.container).toBe("running");
    expect(status.network).toBe("loopback");
    expect(fake.calls).not.toContain("container info --format {{.ServerVersion}}");
  });

  it("does not report a running container as ready when its viewer is public", async () => {
    const fake = runner({
      "/usr/bin/which docker": "docker\n",
      "/usr/bin/which podman": new Error("missing"),
      "docker info --format {{.ServerVersion}}": "27\n",
      [`docker image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
      [`docker inspect ${CONTAINER}`]: readyInspect({
        HostConfig: {
          Memory: 4 * 1024 * 1024 * 1024,
          MemorySwap: 4 * 1024 * 1024 * 1024,
          NanoCpus: 2_000_000_000,
          PidsLimit: 512,
          CapDrop: ["ALL"],
          CapAdd: ["CAP_SETUID", "CAP_SETGID"],
          PortBindings: { "6901/tcp": [{ HostIp: "0.0.0.0" }] },
        },
      }),
    });

    const status = await containerComputerStatus(fake.run, "linux");

    expect(status.container).toBe("running");
    expect(status.network).toBe("unsafe");
    expect(status.ready).toBe(false);
  });

  it("rejects a privileged or host-namespaced Local VM even with correct limits", async () => {
    const base = JSON.parse(readyInspect())[0].HostConfig;
    for (const override of [
      { Privileged: true },
      { IpcMode: "host" },
      { PidMode: "host" },
      { CgroupnsMode: "host" },
      { SecurityOpt: ["seccomp=unconfined"] },
      { DeviceRequests: [{ Driver: "nvidia" }] },
      { AutoRemove: true },
      { RestartPolicy: { Name: "always", MaximumRetryCount: 0 } },
    ]) {
      const fake = runner({
        ...linuxDocker,
        [`docker inspect ${CONTAINER}`]: readyInspect({ HostConfig: { ...base, ...override } }),
      });
      const status = await containerComputerStatus(fake.run, "linux");
      expect(status.security, JSON.stringify(override)).toBe("unsafe");
      expect(status.ready).toBe(false);
    }
  });

  it("rejects missing or unexpected host mounts instead of exposing them to the bot", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect({
        Mounts: [
          { Type: "bind", Source: VM_WORKSPACE_DIR, Destination: VM_WORKSPACE_GUEST, RW: true },
          { Type: "bind", Source: "/tmp/unexpected", Destination: "/host", RW: true },
        ],
      }),
    });

    const status = await containerComputerStatus(fake.run, "linux");

    expect(status.persistence).toBe("unsafe");
    expect(status.ready).toBe(false);
    expect(status.problem).toBe("The existing Local VM is missing its durable folder; recreate it");
  });

  it("does not mistake an unrelated container executable for Apple container off macOS", async () => {
    const fake = runner({
      "where.exe docker": new Error("missing"),
      "where.exe podman": new Error("missing"),
    });

    const status = await containerComputerStatus(fake.run, "win32");

    expect(status.runtime).toBeNull();
    expect(fake.calls).not.toContain("where.exe container");
  });

  it("reports ready only after image, limits, network, folder and screen pass", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect(),
      [probeOf("docker", CONTAINER)]: "",
    });

    const status = await containerComputerStatus(fake.run, "linux");

    expect(status).toMatchObject({
      imageMatches: true,
      managed: true,
      network: "loopback",
      security: "hardened",
      persistence: "durable",
      desktopReady: true,
      desktop_error: null,
      ready: true,
      problem: null,
    });
    expect(status.viewer_url).toContain("#autoconnect=true&resize=scale&password=secret123");
  });

  it("can inspect the viewer without waiting for the desktop", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect(),
    });
    const status = await containerComputerStatus(fake.run, "linux", undefined, { probeDesktop: false });
    expect(status.viewer_url).toContain("#autoconnect=true&resize=scale&password=secret123");
    expect(status.managed).toBe(true);
    expect(fake.calls.some(call => call.startsWith("docker exec"))).toBe(false);
  });

  it("raises the process cap of a desktop made under an older, lower one, in place and once", async () => {
    const statusOf = async (botId: string, pids: number | null, targetLabel?: string) => {
      const target = perBotLocalVmTarget(botId);
      const detail = JSON.parse(perBotReadyInspect(botId, 49152, targetLabel))[0];
      detail.HostConfig.PidsLimit = pids;
      const update = `docker update --pids-limit ${PIDS_LIMIT} ${target.containerName}`;
      const fake = runner({
        ...linuxDocker,
        [`docker inspect ${target.containerName}`]: JSON.stringify([detail]),
        [update]: target.containerName,
      });
      const read = async () => {
        await containerComputerStatus(fake.run, "linux", target, { probeDesktop: false });
        await new Promise((resolve) => setImmediate(resolve));
      };
      await read();
      const first = fake.calls.filter((call) => call === update).length;
      await read();
      return { first, total: fake.calls.filter((call) => call === update).length };
    };

    expect(PIDS_LIMIT, "Firefox alone needs about 430 threads for seven tabs").toBeGreaterThanOrEqual(4096);
    expect(await statusOf("pids-old", 512), "a VM made under the 512 cap keeps crashing Firefox").toEqual({ first: 1, total: 1 });
    expect(await statusOf("pids-current", PIDS_LIMIT)).toEqual({ first: 0, total: 0 });
    expect(await statusOf("pids-unlimited", -1)).toEqual({ first: 0, total: 0 });
    expect(await statusOf("pids-unset", null)).toEqual({ first: 0, total: 0 });
    expect(await statusOf("pids-chosen", 1024), "a cap someone chose stays").toEqual({ first: 0, total: 0 });
    expect(await statusOf("pids-foreign", 512, perBotLocalVmTarget("someone-else").label), "never another container")
      .toEqual({ first: 0, total: 0 });
  });

  it("says why the desktop did not start", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect(),
      [probeOf("docker", CONTAINER)]: new Error("Command failed: docker exec\nits screen did not start\n"),
    });
    expect(await containerComputerStatus(fake.run, "linux")).toMatchObject({
      desktopReady: false, ready: false, problem: "The Local VM desktop failed to start: its screen did not start",
    });
  });

  it.each([
    ["the shared image", olderLabels, true],
    ["the image before it, whose browser was another one", {}, false],
  ])("knows a desktop from an older version of %s, and whether its sign-ins stay", async (_name, labels, keepsSignIns) => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect({ Config: { Labels: { [MANAGED_LABEL]: "1", [WORKSPACE_LABEL]: "1", ...labels } } }),
    });
    expect(await containerComputerStatus(fake.run, "linux")).toMatchObject({
      managed: true, imageMatches: false, ready: false, keepsSignIns, problem: "The existing Local VM uses an older desktop; recreate it",
    });
    expect(fake.calls.some((call) => call.startsWith("docker exec"))).toBe(false);
  });

  it("does not treat an unlabelled image under the local tag as prepared", async () => {
    const fake = runner({
      "/usr/bin/which docker": "docker\n",
      "/usr/bin/which podman": new Error("missing"),
      "docker info --format {{.ServerVersion}}": "29\n",
      [`docker image inspect ${BOT_DESKTOP_IMAGE}`]: JSON.stringify([{ Config: { Labels: {} } }]),
      [`docker inspect ${CONTAINER}`]: new Error("missing container"),
    });

    const status = await containerComputerStatus(fake.run, "linux");

    expect(status.image).toBe(false);
    expect(status.problem).toBe("Download the desktop first");
  });
});

describe("the picture of a Local VM", () => {
  const answering = (stdout: string) => runner({
    ...linuxDocker,
    [`docker inspect ${CONTAINER}`]: readyInspect(),
    [probeOf("docker", CONTAINER)]: "",
    [pictureOf("docker", CONTAINER)]: stdout,
  }).run;

  // The live screen poller broadcasts a frame verbatim to every SSE client, and the phone renders nothing but those
  // events: a data URL there would reach it as base64 that decodes to garbage.
  it("is raw base64 with a bare format for the screen poller, and a data URL for a page", async () => {
    expect(await containerComputerFrame(answering(picture), "linux")).toEqual({ png: picture, format: "jpeg" });
    expect(await containerComputerScreenshot(answering(picture), "linux")).toBe(`data:image/jpeg;base64,${picture}`);
  });

  it("is refused when it arrived cut off", async () => {
    await expect(containerComputerFrame(answering(picture.slice(0, 400)), "linux")).rejects.toThrow("The Local VM returned an incomplete picture");
  });
});

describe("containerComputerAction", () => {
  it("never removes an exact-name container without dusk bot ownership labels", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect({
        Config: { Labels: preparedLabels, Env: [] },
      }),
    });

    await expect(containerComputerAction("remove", fake.run, "linux")).rejects.toThrow(
      /not created by Tako.*remove it manually/i,
    );
    expect(fake.calls).not.toContain(`docker rm -f ${CONTAINER}`);
  });

  it("removes a verified dusk bot container even when its version labels are stale", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect({
        Config: { Labels: { [MANAGED_LABEL]: "1", [WORKSPACE_LABEL]: "1", ...olderLabels }, Env: [] },
      }),
      [`docker rm -f ${CONTAINER}`]: "",
    });

    await containerComputerAction("remove", fake.run, "linux");

    expect(fake.calls).toContain(`docker rm -f ${CONTAINER}`);
  });

  it("fails closed instead of giving Apple container an invalid dynamic-port spec", async () => {
    const target = perBotLocalVmTarget("bot-a");
    const fake = runner({
      "/usr/bin/which docker": new Error("missing"),
      "/usr/bin/which podman": new Error("missing"),
      "/usr/bin/which container": "container\n",
      "container system status": "running\n",
      [`container image inspect ${BOT_DESKTOP_IMAGE}`]: appleImageInspect([appleImageVariant(preparedLabels)]),
      [`container inspect ${target.containerName}`]: new Error("missing container"),
    });

    await expect(containerComputerAction("run", fake.run, "darwin", target)).rejects.toThrow(
      "require Docker or Podman",
    );
    expect(fake.calls.some((call) => call.startsWith("container run "))).toBe(false);
  });

  it("does not create a VM before its managed image is prepared", async () => {
    const fake = runner({
      "/usr/bin/which docker": "docker\n",
      "/usr/bin/which podman": new Error("missing"),
      "docker info --format {{.ServerVersion}}": "29\n",
      [`docker image inspect ${BOT_DESKTOP_IMAGE}`]: new Error("missing image"),
      [`docker inspect ${CONTAINER}`]: new Error("missing container"),
    });

    await expect(containerComputerAction("run", fake.run, "linux")).rejects.toThrow(
      "Download the desktop before creating the Local VM",
    );
    expect(fake.calls.some((call) => call.startsWith("docker run "))).toBe(false);
  });

  it("resumes a compatible stopped desktop without removing it", async () => {
    const fake = runner({
      ...linuxDocker,
      [`docker inspect ${CONTAINER}`]: readyInspect({ State: { Running: false, FinishedAt: "2026-10-01T12:00:00Z" } }),
      [`docker start ${CONTAINER}`]: CONTAINER,
    });

    const stopped = await containerComputerStatus(fake.run, "linux");
    expect(localVmResumable(stopped)).toBe(true);
    expect(stopped.resumable).toBe(true);
    expect(stopped.stopped_at).toBe("2026-10-01T12:00:00Z");
    await containerComputerAction("start", fake.run, "linux");
    expect(fake.calls).toContain(`docker start ${CONTAINER}`);
    expect(fake.calls.some(call => call.includes(" rm ") || call.includes(" run "))).toBe(false);
  });
});

describe("replacing a Local VM made from an older image", () => {
  function machine(newOneStarts: boolean) {
    const target = perBotLocalVmTarget("bot-old");
    const older = JSON.parse(perBotReadyInspect("bot-old", 41_000))[0];
    older.Config.Labels = { ...older.Config.Labels, ...olderLabels };
    const containers = new Map<string, { detail: unknown; running: boolean; made: "before" | "now" }>([[target.containerName, { detail: older, running: true, made: "before" }]]);
    const run: CommandRunner = async (command, args) => {
      if (command === "/usr/bin/which") { if (args[0] !== "docker") throw new Error("missing"); return { stdout: "docker" }; }
      const name = args.at(-1)!;
      switch (args[0]) {
        case "info": return { stdout: "29" };
        case "image": return { stdout: preparedImageInspect() };
        case "inspect": {
          const found = containers.get(name);
          if (!found) throw new Error("no such container");
          return { stdout: JSON.stringify([{ ...(found.detail as object), State: { Running: found.running } }]) };
        }
        case "stop": containers.get(name)!.running = false; return { stdout: "" };
        case "rename": {
          const moved = containers.get(args[1]!);
          if (!moved || containers.has(name)) throw new Error("cannot rename");
          containers.delete(args[1]!);
          containers.set(name, moved);
          return { stdout: "" };
        }
        case "rm": if (!containers.delete(name)) throw new Error("no such container"); return { stdout: "" };
        case "run":
          containers.set(args[args.indexOf("--name") + 1]!, { detail: JSON.parse(perBotReadyInspect("bot-old", 41_001))[0], running: true, made: "now" });
          return { stdout: "" };
        case "exec": if (!newOneStarts) throw new Error("its screen did not start"); return { stdout: "" };
        default: throw new Error(`unexpected ${args.join(" ")}`);
      }
    };
    return { target, run, left: () => [...containers].map(([name, { made }]) => [name, made]) };
  }

  it("leaves one container, the new one, on the same folder", async () => {
    const { target, run, left } = machine(true);
    expect(await containerComputerAction("replace", run, "linux", target)).toMatchObject({ imageMatches: true, ready: true, persistence: "durable" });
    expect(left()).toEqual([[target.containerName, "now"]]);
  });

  it("puts the old one back when the new one's screen doesn't start", async () => {
    const { target, run, left } = machine(false);
    await expect(containerComputerAction("replace", run, "linux", target)).rejects.toThrow("its screen did not start");
    expect(left()).toEqual([[target.containerName, "before"]]);
  });
});

describe("setupCommands", () => {
  it("derives opaque, distinct per-bot container and workspace identities", () => {
    const a = perBotLocalVmTarget("bot-a");
    const b = perBotLocalVmTarget("bot-b");

    expect(a).toEqual(perBotLocalVmTarget("bot-a"));
    expect(a.key).not.toBe(b.key);
    expect(a.containerName).not.toBe(b.containerName);
    expect(a.workspaceDir).not.toBe(b.workspaceDir);
    expect(a.containerName).not.toContain("bot-a");
    expect(a.workspaceDir).not.toContain("bot-a");
  });

  it("asks Docker for an ephemeral loopback viewer port for each per-bot VM", () => {
    const target = perBotLocalVmTarget("bot-a");
    const args = containerRunArgs("docker", "secret", target);
    const command = ["docker", ...args].join(" ");

    expect(command).toContain(`--name ${target.containerName}`);
    expect(command).toContain(`--label ${TARGET_LABEL}=${target.label}`);
    expect(command).toContain(`source=${target.workspaceDir},target=${VM_WORKSPACE_GUEST}`);
    expect(command).toContain("-p 127.0.0.1::6901");
    expect(command).not.toContain("127.0.0.1:6080:6901");
    expect(args).not.toContain("--userns");
    expect(args).not.toContain("--user");
    expect(command).not.toContain("relabel=");
  });

  it("does not invent Docker commands when no runtime was detected", () => {
    const commands = setupCommands(null, "darwin");
    expect(commands.pull).toBeNull();
    expect(commands.run).toBeNull();
    expect(commands.start).toBeNull();
    expect(commands.install).toContain("podman");
    expect(commands.install).not.toContain("Docker");
  });

  it("publishes only the password-protected viewer and only on loopback", () => {
    const command = setupCommands("podman", "linux").run!;
    expect(command).toContain("-p 127.0.0.1:6080:6901");
    expect(command).not.toContain(" -p 6080:6901");
    expect(command).not.toContain("5900");
    expect(command).toContain("VNC_PW=CHANGE_ME");
  });

  it("offers a start command for a stopped compatible desktop", () => {
    expect(setupCommands("docker", "linux").start).toBe(`docker start ${CONTAINER}`);
  });

  it("limits resources and retains only the sandbox supervisor's identity-switch caps", () => {
    const command = setupCommands("docker", "linux").run!;
    expect(command).toContain("--memory 4g --memory-swap 4g");
    expect(command).toContain("--cpus 2 --pids-limit 4096");
    expect(command).toContain("--ipc private --cgroupns private");
    expect(command).toContain("--cap-drop ALL --cap-add SETUID --cap-add SETGID");
    expect(command).toContain(`--label ${MANAGED_LABEL}=1`);
    expect(command).toContain(`--label ${BOT_DESKTOP_LABEL}=${BOT_DESKTOP_VERSION}`);
    expect(command).toContain(`--label ${WORKSPACE_LABEL}=1`);
    expect(command).toContain(`--hostname ${CONTAINER}`);
    expect(command).toContain(
      `--mount type=bind,source=${VM_WORKSPACE_DIR},target=${VM_WORKSPACE_GUEST}`,
    );
  });

  it("asks rootless Podman to map and privately relabel the durable workspace", () => {
    const command = setupCommands("podman", "linux").run!;
    expect(command).not.toContain("--privileged");
    expect(command).not.toContain("unconfined");
    expect(command).toContain(
      `--mount type=bind,source=${VM_WORKSPACE_DIR},target=${VM_WORKSPACE_GUEST},relabel=private`,
    );
    expect(command).toContain("--userns keep-id:uid=1000,gid=1000 --user 0:0");
    expect(command).not.toContain("U=true");
  });

  it("keeps per-bot Podman workspaces separate without recursively changing their owner", () => {
    for (const id of ["podman-a", "podman-b"]) {
      const target = perBotLocalVmTarget(id);
      const args = containerRunArgs("podman", "secret", target);
      expect(args.slice(args.indexOf("--userns"), args.indexOf("--userns") + 4))
        .toEqual(["--userns", "keep-id:uid=1000,gid=1000", "--user", "0:0"]);
      expect(args[args.indexOf("--mount") + 1]).toBe(
        `type=bind,source=${target.workspaceDir},target=${VM_WORKSPACE_GUEST},relabel=private`,
      );
      expect(args).toContain("127.0.0.1::6901");
    }
  });

  it("downloads and runs the one desktop image", () => {
    expect(setupCommands("docker", "linux").pull).toBe(`docker pull ${BOT_DESKTOP_IMAGE}`);
    expect(setupCommands("docker", "linux").run!.endsWith(` ${BOT_DESKTOP_IMAGE}`)).toBe(true);
  });

  it("generates Apple container lifecycle commands without Docker-only flags", () => {
    const commands = setupCommands("container", "darwin");
    expect(commands.runtimeStart).toBe("container system start");
    expect(commands.pull).toBe(`container image pull ${BOT_DESKTOP_IMAGE}`);
    expect(commands.remove).toBe(`container rm --force ${CONTAINER}`);
    expect(commands.run).toContain("--memory 4g --cpus 2 --cap-drop ALL");
    expect(commands.run).not.toContain("--memory-swap");
  });

  it("offers the supported Podman Desktop installer on Windows", () => {
    expect(setupCommands(null, "win32").install).toBe("winget install -e --id RedHat.Podman-Desktop");
  });
});

describe("localVmRecreatableOnDemand", () => {
  const linuxPodman = {
    "/usr/bin/which docker": new Error("missing"),
    "/usr/bin/which podman": "podman\n",
    "podman info --format json": '{"host":{"arch":"amd64"}}\n',
  };

  it("recreates a Local VM the idle timer removed", async () => {
    const target = SHARED_LOCAL_VM_TARGET;
    const fake = runner({
      ...linuxPodman,
      [`podman image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
      [`podman inspect ${target.containerName}`]: new Error("no such container"),
    });

    const status = await containerComputerStatus(fake.run, "linux", target);

    expect(status.container).toBe("missing");
    expect(status.problem).toBe("Create the Local VM");
    expect(localVmRecreatableOnDemand(status)).toBe(true);
  });

  it("does not recreate an existing stopped container", async () => {
    const target = SHARED_LOCAL_VM_TARGET;
    const detail = JSON.parse(readyInspect())[0];
    detail.State = { Running: false, Status: "exited" };
    const fake = runner({
      ...linuxPodman,
      [`podman image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
      [`podman inspect ${target.containerName}`]: JSON.stringify([detail]),
    });

    const status = await containerComputerStatus(fake.run, "linux", target);

    expect(status.container).toBe("stopped");
    expect(localVmRecreatableOnDemand(status)).toBe(false);
  });

  it("does not create anything when no container runtime is installed", async () => {
    const fake = runner({
      "/usr/bin/which docker": new Error("missing"),
      "/usr/bin/which podman": new Error("missing"),
    });

    const status = await containerComputerStatus(fake.run, "linux", SHARED_LOCAL_VM_TARGET);

    expect(status.runtime).toBeNull();
    expect(localVmRecreatableOnDemand(status)).toBe(false);
  });

  it("does not create anything before the desktop image has been prepared", async () => {
    const target = SHARED_LOCAL_VM_TARGET;
    const fake = runner({
      ...linuxPodman,
      [`podman image inspect ${BOT_DESKTOP_IMAGE}`]: new Error("no such image"),
      [`podman inspect ${target.containerName}`]: new Error("no such container"),
    });

    const status = await containerComputerStatus(fake.run, "linux", target);

    expect(status.image).toBe(false);
    expect(localVmRecreatableOnDemand(status)).toBe(false);
  });
});

describe("Auto's Local VM eligibility", () => {
  const base = { runtime: "podman", daemonUp: true, image: true, container: "missing", create_supported: true, ready: false } as unknown as Parameters<typeof autoLocalVmAttachable>[0];
  it("attaches a ready desktop or one whose prepared image can be recreated, and nothing else", () => {
    expect(autoLocalVmAttachable({ ...base, ready: true, container: "running" })).toBe(true);
    expect(autoLocalVmAttachable(base)).toBe(true);
    expect(autoLocalVmAttachable({ ...base, image: false })).toBe(false);
    expect(autoLocalVmAttachable({ ...base, daemonUp: false })).toBe(false);
    expect(autoLocalVmAttachable({ ...base, container: "stopped" })).toBe(false);
    expect(autoLocalVmAttachable({ ...base, runtime: null })).toBe(false);
    expect(autoLocalVmAttachable({ ...base, create_supported: false })).toBe(false);
  });
});

describe("Local VM resume safety", () => {
  it.each([
    { Config: { Labels: { ...preparedLabels, [MANAGED_LABEL]: "0", [WORKSPACE_LABEL]: "1" } } },
    { HostConfig: { Privileged: true } },
    { Mounts: [] },
    { State: { Running: true } },
  ])("refuses an incompatible, unsafe, or running desktop: %j", async patch => {
    const fake = runner({
      "/usr/bin/which docker": "docker\n",
      "docker info --format {{.ServerVersion}}": "29\n",
      [`docker image inspect ${BOT_DESKTOP_IMAGE}`]: preparedImageInspect(),
      [`docker inspect ${CONTAINER}`]: readyInspect({ State: { Running: false }, ...patch }),
    });
    expect((await containerComputerStatus(fake.run, "linux")).resumable).toBe(false);
    await expect(containerComputerAction("start", fake.run, "linux")).rejects.toThrow();
    expect(fake.calls).not.toContain(`docker start ${CONTAINER}`);
  });
});
