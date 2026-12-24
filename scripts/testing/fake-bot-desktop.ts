// What docker says of a bots' desktop on a fake host, and the desktop that answers there.
import { fileURLToPath } from "node:url";

import { BOT_DESKTOP_IMAGE, BOT_DESKTOP_LABEL, BOT_DESKTOP_MODE_LABEL, BOT_DESKTOP_NETWORK, BOT_DESKTOP_VERSION } from "../../packages/shared/bot-desktop.ts";
import { botDesktopVolume, STRICT_CAPABILITIES } from "../../apps/server/bot-desktop.ts";
import { PIDS_LIMIT } from "../../apps/server/container-limits.ts";
import { VPS_CONTAINER_LABEL, VPS_MANAGED_LABEL, VPS_VIEWER_LABEL } from "../../apps/server/vps-computer.ts";

/** Runs as `node <file> <names of the computer> mcp --headed`. */
export const FAKE_AGENT_DESKTOP = fileURLToPath(new URL("../../apps/server/testing/fake-agent-desktop.mjs", import.meta.url));

export const FAKE_DESKTOP_IMAGE = { Id: `sha256:${"a".repeat(64)}`, Config: { Labels: { [BOT_DESKTOP_LABEL]: BOT_DESKTOP_VERSION } } };

/** `docker inspect` of a strict desktop made from the current image. */
export function fakeBotDesktop(name: string, id: string) {
  return {
    Id: id,
    Name: `/${name}`,
    Image: FAKE_DESKTOP_IMAGE.Id,
    Config: {
      Image: BOT_DESKTOP_IMAGE,
      Env: ["VNC_PW=test-viewer-secret", "DUSK_MODE=strict"],
      Labels: { ...FAKE_DESKTOP_IMAGE.Config.Labels, [BOT_DESKTOP_MODE_LABEL]: "strict", [VPS_MANAGED_LABEL]: "1", [VPS_CONTAINER_LABEL]: name, [VPS_VIEWER_LABEL]: "1" },
    },
    State: { Running: true, Status: "running" },
    Mounts: [{ Type: "volume", Name: botDesktopVolume(name), Destination: "/home/cua", Driver: "local" }],
    HostConfig: {
      Binds: [], VolumesFrom: [], NetworkMode: BOT_DESKTOP_NETWORK, PortBindings: {}, PublishAllPorts: false, ReadonlyRootfs: true, Runtime: "runc",
      PidsLimit: PIDS_LIMIT, CapDrop: ["ALL"], CapAdd: STRICT_CAPABILITIES.map((cap) => `CAP_${cap}`), Privileged: false, PidMode: "", IpcMode: "private", UTSMode: "",
      Devices: [], DeviceRequests: [], SecurityOpt: ["no-new-privileges"], UsernsMode: "", CgroupnsMode: "private",
      AutoRemove: false, RestartPolicy: { Name: "no", MaximumRetryCount: 0 },
    },
    NetworkSettings: { Networks: { [BOT_DESKTOP_NETWORK]: { IPAddress: "172.17.0.5" } } },
  };
}
