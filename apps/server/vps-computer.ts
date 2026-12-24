import { DOCKER_NAMES } from "../desktop/legacy-names.mjs";
import { vpsContainerStartedAt } from "./vps-container-start.ts";
import { pollVpsReadiness, readinessCanImprove } from "./vps-readiness.ts";
import { ensureVpsScreenBrowser } from "./vps-browser-ready.ts";
import { isManagedScreenViewerPort } from "./shared-desktop-screens.ts";
import { boxChromes, desktopTunnels, evictVpsBoxChrome, NATIVE_VIEWER_LIFETIME_MS, REMOTE_VIEWER_GRACE_MS, requireLiveScreen, screenKey, stopDesktopTunnel, type VpsScreenConnection } from "./vps-connections.ts";
export { closeVpsScreenConnections, closeVpsDesktopTunnel, closeAllVpsDesktopTunnels, vpsDesktopConnection, type VpsScreenConnection } from "./vps-connections.ts";
// BYO Linux VPS: Docker's SSH transport reaches the user's daemon; one desktop container per bot.
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

import { wholeScreenshot } from "./container-computer.ts";
import { raisePidsLimit } from "./container-limits.ts";
import { forceStopContainer, type DockerCall } from "./vps-container-health.ts";
import { admitVpsDesktop, desktopUpdateArgs, type VpsDesktopLimits } from "./vps-capacity.ts";
import {
  BOT_DESKTOP_IMAGE, BOT_DESKTOP_LABEL, botDesktopIsHardened, botDesktopLabelsMatch, botDesktopMountsAreSafe, botDesktopNetworkIsPrivate,
  containerBotDesktopMode, fetchBotDesktopImage, provisionBotDesktop, type BotDesktopProgress, type DockerHostConfig,
} from "./bot-desktop.ts";
import { DATA_DIR, isValidSshAlias, vpsSshAlias, type AppConfig } from "./config.ts";
import { augmentedPath } from "./env-path.ts";
import { sshForConnection, sshHostOf, vpsDockerCommand } from "./vps-ssh.ts"; import { awaitsFirstStart, prepareHostForDesktop } from "./computer-hosts.ts";
import { boxChromeExecArgs, boxChromeRelay, forwardViewer, isThisServerVps } from "./vps-local.ts";
import { sshViewer } from "./vps-viewer.ts";
import { cancelledCommand, dockerEnv, REMOTE_EXEC_TEARDOWN_MS, dockerUnreachableProblem, retryTransient, runDocker } from "./vps-docker-transport.ts";
import { loadEnvironmentId } from "./environment.ts";
import { MANAGED_VPS_CONTAINER_NAME, VPS_CONTAINER_LABEL, VPS_MANAGED_LABEL, isRenamedManagedCopy } from "./vps-managed-names.ts";
import { desktopPictureOn, desktopProbeOn, desktopProgramOn, forgetSessionOn } from "./computers/virtual/virtual-screen.ts";
import type { AwakeComputer } from "./computers/virtual/virtual-computers.ts";

export { VPS_CONTAINER_LABEL, VPS_MANAGED_LABEL } from "./vps-managed-names.ts";
export const VPS_ENVIRONMENT_LABEL = DOCKER_NAMES.label("environment");
export const VPS_VIEWER_LABEL = DOCKER_NAMES.label("vps-viewer");
export const VPS_CONTAINER_PREFIX = DOCKER_NAMES.vpsPrefix;
// Lazy: index must finish data migration and take the writer lease before this may create the data directory.
let vpsEnvironmentIdCache: string | null = null;
function vpsEnvironmentId(): string {
  if (!vpsEnvironmentIdCache) vpsEnvironmentIdCache = loadEnvironmentId(DATA_DIR);
  return vpsEnvironmentIdCache;
}
// killCliTree also waits up to one second for the forced group exit.
const COMMAND_TIMEOUT_KILL_GRACE_MS = REMOTE_EXEC_TEARDOWN_MS + 1_000;

const CONTAINER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/;
const CONTAINER_ID = /^[a-f0-9]{12,64}$/i;
const FULL_CONTAINER_ID = /^[a-f0-9]{64}$/i;
const IMAGE_ID = /^sha256:[a-f0-9]{64}$/i;
const INTERNAL_VIEWER_PORT = 6901;
const VIEWER_VERSION = "1";
const lifecycleLocks = new Map<string, Promise<void>>();

/** The app config reloads in place: across awaits it could inspect one host and mutate another. */
function snapshotVpsConfig(cfg: AppConfig): AppConfig {
  const sshAlias = vpsSshAlias(cfg);
  return sshAlias ? { vps: { sshAlias } } : {};
}

export function vpsLifecycleBusy(): boolean {
  return lifecycleLocks.size > 0;
}

export function vpsComputerPreparing(cfg: AppConfig, botId: string): boolean {
  const key = vpsLockKey(cfg, botId);
  return key !== null && (pendingProvisions.has(key) || pendingUpdates.has(key));
}
const LOCK_ACQUIRE_TIMEOUT_MS = 5_000;
const STATUS_CACHE_TTL_MS = 3_000;
const statusCache = new Map<string, { status: VpsComputerStatus; expiresAt: number }>();
// the last passing desktop probe per container: opening a viewer right after a wake need not repeat it
const verifiedDesktops = new Map<string, { containerId: string; startedAt: string | undefined; at: number }>();
const JOIN_REUSES_PROBE_MS = 10_000;
const REPLACEMENT_STARTS_WITHIN_MS = 30_000;
export const vpsTransportTiming = { retryDelays: [400, 1_500] as readonly number[] };
const pendingStatuses = new Map<string, Promise<VpsComputerStatus>>();
const pendingFreshStatuses = new Map<string, Promise<VpsComputerStatus>>();
const pendingProvisions = new Map<string, Promise<VpsComputerStatus>>();
// outdated desktops being replaced on their home volume, by a turn or by the background update
const pendingUpdates = new Map<string, Promise<VpsComputerStatus>>();
const updatingDesktops = new Set<string>();
const SCREENSHOT_BUDGET_MS = 35_000;
const PREPARATION_LOCK_TIMEOUT_MS = SCREENSHOT_BUDGET_MS + LOCK_ACQUIRE_TIMEOUT_MS;
type VpsScreenshot = { png: string; format: "png" | "jpeg" };
const pendingScreenshots = new Map<string, Promise<VpsScreenshot>>();
const viewerConnections = new Map<string, { privateIp: string; password: string }>();

function invalidateVpsStatus(key: string): void {
  statusCache.delete(key);
  // An inspection begun before a mutation must not be joined or republish its result after it.
  pendingStatuses.delete(key);
  pendingFreshStatuses.delete(key);
}

export interface VpsCommandOptions {
  input?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type VpsCommandRunner = (
  args: string[],
  options?: VpsCommandOptions,
) => Promise<{ stdout: string; stderr: string }>;

/** `update`: replaces an outdated bot desktop on its home volume and leaves the new one asleep. */
export type VpsLifecycleAction = "provision" | "start" | "stop" | "remove" | "update";

export function vpsStartsForTurn(input: { wants: "cloud" | "vm" | "local" | "off" | undefined; autoStartVps?: boolean; automationSource?: string }): boolean {
  if (input.wants === "cloud") return true;
  if (input.wants !== undefined) return false;
  return input.autoStartVps === true || Boolean(input.automationSource);
}

export function vpsUnavailableHint(input: { automationSource?: string; autoStartVps?: boolean; reachable?: boolean }): string {
  if (input.automationSource) return "This scheduled run tried to start the VPS computer and could not reach it. Check the VPS connection in Settings → Models → API keys.";
  if (input.autoStartVps || input.reachable === false) return "Check the VPS connection in Settings → Models → API keys.";
  return input.reachable ? "To wake it, set where this bot works to Cloud desktop in its settings." : "";
}

export interface VpsComputerStatus {
  configured: boolean;
  sshAlias: string | null;
  daemonUp: boolean;
  image: boolean;
  imageMatches: boolean;
  managed: boolean;
  container: "running" | "stopped" | "missing";
  network: "private" | "unsafe" | "unknown";
  mounts: "none" | "unsafe" | "unknown";
  security: "hardened" | "unsafe" | "unknown";
  desktopReady: boolean;
  desktop_error: string | null;
  ready: boolean;
  problem: string | null;
  image_ref: string;
  container_name: string;
  container_id: string | null;
  container_started_at?: string;
  image_id: string | null;
  /** False on a desktop from before the home volume: its files are inside the container and end with it. */
  keepsFiles: boolean;
  /** A desktop Tako made from an older image, otherwise safe: it is replaced on its home volume by itself. */
  outdated?: boolean;
  /** That replacement is under way. */
  updating?: boolean;
}

export interface ManagedVpsOwner {
  botId: string;
  name: string;
  inUse: boolean;
}

export interface ManagedVpsInventoryInstance {
  name: string;
  state: "created" | "restarting" | "running" | "removing" | "paused" | "exited" | "dead" | "unknown";
  /** The SSH alias whose host holds this container. */
  vpsAlias: string;
  ownerBotId: string | null;
  ownerName: string | null;
  orphaned: boolean;
  inUse: boolean;
}

export interface ManagedVpsInventory {
  configured: boolean;
  available: boolean;
  /** Every alias the listing covers: the default first, then each bot's own. */
  vpsAliases: string[];
  problem: string | null;
  instances: ManagedVpsInventoryInstance[];
}

function containerNamePart(botId: string): string {
  return botId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "bot";
}

export function vpsContainerName(botId: string): string {
  const hash = createHash("sha256").update(botId).digest("hex").slice(0, 12);
  return `${VPS_CONTAINER_PREFIX}-${containerNamePart(botId)}-${hash}`;
}

export function vpsDockerArgs(alias: string, args: string[]): string[] {
  // a server on the linked VPS drives its own daemon
  if (isThisServerVps(alias)) return args;
  if (!isValidSshAlias(alias)) {
    throw new Error("invalid VPS SSH config alias");
  }
  return ["-H", `ssh://${alias}`, ...args];
}

/** Never published by Docker: SSH forwards one loopback port to noVNC, and every caller-controlled part is validated before argv. */
export function vpsSshTunnelArgs(alias: string, localPort: number, privateIp: string, configPath: string | null = null, remotePort = INTERNAL_VIEWER_PORT): string[] {
  if (!isValidSshAlias(alias)) throw new Error("invalid VPS SSH config alias");
  if (!Number.isInteger(localPort) || localPort < 1024 || localPort > 65535) {
    throw new Error("invalid VPS viewer port");
  }
  if (!isManagedScreenViewerPort(remotePort)) throw new Error("invalid VPS viewer port");
  if (!privateDockerIpv4(privateIp)) throw new Error("invalid VPS private container address");
  return [
    ...(configPath ? ["-F", configPath] : []),
    "-N",
    "-o",
    "BatchMode=yes",
    "-o",
    "ExitOnForwardFailure=yes",
    "-o",
    "PermitLocalCommand=no",
    "-o",
    "ServerAliveInterval=30",
    "-o",
    "ServerAliveCountMax=3",
    "-L",
    `127.0.0.1:${localPort}:${privateIp}:${remotePort}`,
    alias,
  ];
}

export async function defaultRunner(args: string[], options: VpsCommandOptions = {}): Promise<{ stdout: string; stderr: string }> {
  if (options.signal?.aborted) throw cancelledCommand();
  const ssh = await sshForConnection(DATA_DIR, sshHostOf(args));
  try {
    return await runDocker(vpsDockerCommand(args, ssh.config), options);
  } finally {
    ssh.removeLogin();
  }
}

function emptyStatus(botId: string, alias: string | null): VpsComputerStatus {
  return {
    configured: Boolean(alias),
    sshAlias: alias,
    daemonUp: false,
    image: false,
    imageMatches: false,
    managed: false,
    container: "missing",
    network: "unknown",
    mounts: "unknown",
    security: "unknown",
    desktopReady: false,
    desktop_error: null,
    ready: false,
    problem: isThisServerVps(alias) ? "Docker is not running on this server"
      : alias ? "Docker over SSH is not reachable" : "Configure a VPS SSH alias in Settings → Models → API keys",
    image_ref: BOT_DESKTOP_IMAGE,
    keepsFiles: true,
    container_name: vpsContainerName(botId),
    container_id: null,
    image_id: null,
  };
}

/** Docker and Podman report "No such object/image/container"; any other inspect failure is transport, not absence. */
function isMissingObjectMessage(message: string): boolean {
  return /no such (object|image|container)/i.test(message);
}

function transportFailure(message: string, alias: string | null): string {
  return dockerUnreachableProblem(message, { thisServer: isThisServerVps(alias), alias });
}

function privateDockerIpv4(value: string | undefined): boolean {
  if (!value) return false;
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

function viewerPassword(env: string[] | undefined): string | null {
  const value = env?.find((entry) => entry.startsWith("VNC_PW="))?.slice("VNC_PW=".length);
  return value && /^[A-Za-z0-9_-]{8,128}$/.test(value) ? value : null;
}

function statusProblem(status: VpsComputerStatus): string | null {
  if (!status.configured) return "Configure a VPS SSH alias in Settings → Models → API keys";
  if (!status.daemonUp) return "Docker over SSH could not reach the VPS; check the SSH alias and Docker on the VPS";
  if (status.outdated) return "This computer is on an older version and updates itself before its next use";
  if (status.managed && !status.keepsFiles) return "This computer was made with an older image that Tako no longer runs, so a new one is needed. Its files stay in the old one until it is replaced";
  if (!status.image) return `Prepare the Tako desktop image on the VPS (${BOT_DESKTOP_IMAGE})`;
  if (status.container === "missing") return "No Tako container exists for this bot on the VPS";
  if (!status.imageMatches) return "The VPS container uses an incompatible or untrusted Tako image";
  if (!status.managed) return "The VPS container name is occupied by a container Tako did not create";
  if (status.network === "unsafe") return "The VPS container uses an unapproved network or publishes ports; refusing to use it";
  if (status.mounts === "unsafe") return "The VPS container has host mounts; refusing to use it";
  if (status.security === "unsafe") return "The VPS container has unsupported privilege, isolation, or automatic-removal settings";
  if (status.container === "stopped") return "The Tako VPS container is stopped";
  if (status.desktop_error) return `The VPS desktop failed to start: ${status.desktop_error}`;
  if (!status.desktopReady) return "The VPS container started, but its desktop is not ready yet";
  return null;
}

async function computeVpsComputerStatus(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner,
  /** `probe: false` doesn't ask the desktop itself (its picture needs no answer), leaving desktopReady false. */
  options: { reuseProbeWithinMs?: number; probe?: boolean } = {},
): Promise<VpsComputerStatus> {
  const alias = vpsSshAlias(cfg);
  const status = emptyStatus(botId, alias);
  if (!alias) return status;
  if (awaitsFirstStart(alias)) return { ...status, daemonUp: true, problem: "No Tako container exists for this bot on the VPS" };
  viewerConnections.delete(`${alias}:${status.container_name}`);
  const run = (args: string[], timeoutMs = 10_000, input?: string) =>
    runner(vpsDockerArgs(alias, args), { timeoutMs, input });
  // Retry only read-only inspections, never an exec or mutation whose outcome a lost connection hides.
  const inspect = (args: string[]) => retryTransient(() => run(args), vpsTransportTiming.retryDelays);

  let inspectedImageId: string | null = null;
  // false only on a transport failure, with the problem already set
  const inspectImage = async (): Promise<boolean> => {
    try {
      const inspected = JSON.parse((await inspect(["image", "inspect", status.image_ref])).stdout) as Array<{
        Id?: string;
        id?: string;
        Config?: { Labels?: Record<string, string> };
        config?: { Labels?: Record<string, string>; labels?: Record<string, string> };
      }>;
      const image = inspected[0];
      const labels = image?.Config?.Labels ?? image?.config?.Labels ?? image?.config?.labels;
      const imageId = image?.Id ?? image?.id;
      inspectedImageId = imageId && IMAGE_ID.test(imageId) ? imageId : null;
      status.image_id = inspectedImageId;
      status.image = Boolean(inspectedImageId) && botDesktopLabelsMatch(labels);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isMissingObjectMessage(message)) { status.problem = transportFailure(message, alias); return false; }
    }
    status.daemonUp = true;
    return true;
  };
  const [imageInspected, containerInspection] = await Promise.all([
    inspectImage(),
    inspect(["inspect", status.container_name]).then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    ),
  ]);
  if (!imageInspected) return status;

  try {
    if ("error" in containerInspection) throw containerInspection.error;
    const inspected = JSON.parse(containerInspection.result.stdout) as Array<{
      Config?: { Image?: string; Labels?: Record<string, string>; Env?: string[] };
      HostConfig?: DockerHostConfig & {
        Binds?: string[] | null;
        VolumesFrom?: string[] | null;
        NetworkMode?: string;
        PortBindings?: Record<string, unknown> | null;
        PublishAllPorts?: boolean;
      };
      Id?: string;
      id?: string;
      Image?: string;
      NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }> | null };
      Mounts?: unknown;
      State?: { Running?: boolean; StartedAt?: unknown };
    }>;
    const detail = inspected[0];
    const labels = detail?.Config?.Labels;
    status.keepsFiles = Boolean(labels?.[BOT_DESKTOP_LABEL]);
    const containerId = detail?.Id ?? detail?.id;
    status.container_id = containerId && CONTAINER_ID.test(containerId) ? containerId : null;
    status.container = detail?.State?.Running ? "running" : "stopped";
    const startedAt = vpsContainerStartedAt(detail?.State?.StartedAt);
    if (startedAt) status.container_started_at = startedAt;
    status.imageMatches =
      status.image &&
      Boolean(status.container_id) &&
      (detail?.Config?.Image === status.image_ref || detail?.Config?.Image === inspectedImageId) &&
      Boolean(inspectedImageId) &&
      detail?.Image === inspectedImageId &&
      botDesktopLabelsMatch(labels) &&
      labels?.[VPS_VIEWER_LABEL] === VIEWER_VERSION;
    const environmentLabel = labels?.[VPS_ENVIRONMENT_LABEL];
    status.managed =
      labels?.[VPS_MANAGED_LABEL] === "1" &&
      labels?.[VPS_CONTAINER_LABEL] === status.container_name &&
      (environmentLabel === undefined || environmentLabel === vpsEnvironmentId());
    if (status.managed && status.imageMatches && status.container_id) raisePidsLimit(status.container_id, detail?.HostConfig?.PidsLimit, run);
    const networks = detail?.NetworkSettings?.Networks;
    status.network = botDesktopNetworkIsPrivate(detail?.HostConfig, networks) ? "private" : "unsafe";
    // the bot desktop's one mount is its own home volume, so "none" here means no host mounts
    status.mounts = botDesktopMountsAreSafe(status.container_name, detail ?? {}) ? "none" : "unsafe";
    status.security = botDesktopIsHardened(detail?.HostConfig, containerBotDesktopMode(labels, detail?.Config?.Env)) ? "hardened" : "unsafe";

    const connectionKey = `${alias}:${status.container_name}`;
    const privateIp = Object.values(detail?.NetworkSettings?.Networks ?? {})[0]?.IPAddress;
    const password = viewerPassword(detail?.Config?.Env);
    if (status.managed && privateIp && privateDockerIpv4(privateIp) && password) {
      viewerConnections.set(connectionKey, { privateIp, password });
    } else {
      viewerConnections.delete(connectionKey);
    }

    const containerRef = status.container_id;
    const canProbe =
      status.container === "running" &&
      status.imageMatches &&
      status.managed &&
      status.network === "private" &&
      status.mounts === "none" &&
      status.security === "hardened";
    const verified = verifiedDesktops.get(connectionKey);
    if (canProbe && containerRef && options.reuseProbeWithinMs && verified?.containerId === containerRef &&
      verified.startedAt === status.container_started_at && Date.now() - verified.at < options.reuseProbeWithinMs) {
      status.desktopReady = true;
    } else if (canProbe && containerRef && options.probe !== false) {
      verifiedDesktops.delete(connectionKey);
      try {
        await run(desktopProbeOn(containerRef), 20_000);
        status.desktopReady = true;
        verifiedDesktops.set(connectionKey, { containerId: containerRef, startedAt: status.container_started_at, at: Date.now() });
      } catch (error) {
        status.desktopReady = false;
        status.desktop_error = error instanceof Error ? error.message.slice(0, 320) : null;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isMissingObjectMessage(message)) {
      status.container = "missing";
    } else {
      status.daemonUp = false;
      status.problem = transportFailure(message, alias);
      return status;
    }
  }

  status.outdated = vpsDesktopReplaceable(status);
  status.updating = updatingDesktops.has(`${alias}:${status.container_name}`);
  status.problem = statusProblem(status);
  status.ready = status.problem === null;
  return status;
}

export async function vpsComputerStatus(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner = defaultRunner,
  options: { fresh?: boolean } = {},
): Promise<VpsComputerStatus> {
  cfg = snapshotVpsConfig(cfg);
  const key = vpsLockKey(cfg, botId);
  const cacheable = runner === defaultRunner && key !== null;
  if (cacheable && options.fresh) {
    const pending = pendingFreshStatuses.get(key);
    if (pending) return pending;
    invalidateVpsStatus(key);
  } else if (cacheable) {
    const capture = pendingScreenshots.get(key);
    if (capture) await capture.catch(() => {});
    const cached = statusCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.status;
    const pending = pendingStatuses.get(key);
    if (pending) return pending;
  }
  const inspection = computeVpsComputerStatus(cfg, botId, runner, { reuseProbeWithinMs: JOIN_REUSES_PROBE_MS });
  if (cacheable) {
    pendingStatuses.set(key, inspection);
    if (options.fresh) pendingFreshStatuses.set(key, inspection);
  }
  try {
    const status = await inspection;
    if (cacheable && pendingStatuses.get(key) === inspection && !lifecycleLocks.has(key)) {
      statusCache.set(key, { status, expiresAt: Date.now() + STATUS_CACHE_TTL_MS });
    }
    return status;
  } finally {
    if (cacheable && pendingStatuses.get(key) === inspection) pendingStatuses.delete(key);
    if (cacheable && pendingFreshStatuses.get(key) === inspection) pendingFreshStatuses.delete(key);
  }
}

const VPS_INVENTORY_LIMIT = 256;
const VPS_INVENTORY_STATES = new Set<ManagedVpsInventoryInstance["state"]>([
  "created",
  "restarting",
  "running",
  "removing",
  "paused",
  "exited",
  "dead",
]);

type ManagedVpsAliasScan = Pick<ManagedVpsInventory, "available" | "problem" | "instances"> & { containerIds: Map<string, string> };

function inventoryFailure(alias: string, error: unknown): ManagedVpsAliasScan {
  const detail = (error instanceof Error ? error.message : String(error))
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 200);
  return {
    available: false,
    problem: `Docker over SSH could not list managed computers on ${alias}${detail ? `: ${detail}` : ""}`,
    instances: [],
    containerIds: new Map(),
  };
}

function managedVpsState(value: unknown, running: unknown): ManagedVpsInventoryInstance["state"] {
  const state = typeof value === "string" ? value.toLowerCase() : "";
  if (VPS_INVENTORY_STATES.has(state as ManagedVpsInventoryInstance["state"])) {
    return state as ManagedVpsInventoryInstance["state"];
  }
  if (running === true) return "running";
  if (running === false) return "exited";
  return "unknown";
}

async function scanManagedVpsAlias(
  alias: string,
  owners: ManagedVpsOwner[],
  runner: VpsCommandRunner,
): Promise<ManagedVpsAliasScan> {
  try {
    const listed = await runner(vpsDockerArgs(alias, [
      "container",
      "ls",
      "--all",
      "--filter",
      `label=${VPS_MANAGED_LABEL}=1`,
      "--format",
      "{{.ID}}",
    ]), { timeoutMs: 20_000 });
    const ids = [...new Set(listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
    if (ids.length > VPS_INVENTORY_LIMIT || ids.some((id) => !CONTAINER_ID.test(id))) {
      throw new Error("the VPS returned an invalid or unexpectedly large managed-container list");
    }
    if (ids.length === 0) {
      return { available: true, problem: null, instances: [], containerIds: new Map() };
    }

    const inspected = await runner(
      vpsDockerArgs(alias, ["container", "inspect", ...ids]),
      { timeoutMs: 20_000 },
    );
    const details = JSON.parse(inspected.stdout) as unknown;
    if (!Array.isArray(details) || details.length !== ids.length) {
      throw new Error("the VPS returned an incomplete managed-container inventory");
    }

    const ownerByName = new Map(owners.map((owner) => [vpsContainerName(owner.botId), owner]));
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const containerIds = new Map<string, string>();
    const instances: ManagedVpsInventoryInstance[] = [];
    for (const raw of details) {
      if (!raw || typeof raw !== "object") throw new Error("the VPS returned a malformed managed container");
      const detail = raw as {
        Id?: unknown;
        Name?: unknown;
        Config?: { Labels?: unknown };
        State?: { Status?: unknown; Running?: unknown };
      };
      const id = typeof detail.Id === "string" ? detail.Id.toLowerCase() : "";
      const name = typeof detail.Name === "string" ? detail.Name.replace(/^\//, "") : "";
      const labels = detail.Config?.Labels;
      const listedId = ids.find((candidate) => id.startsWith(candidate.toLowerCase()));
      if (listedId && FULL_CONTAINER_ID.test(id) && !seenIds.has(listedId) && isRenamedManagedCopy(name, labels)) { seenIds.add(listedId); continue; }
      if (
        !FULL_CONTAINER_ID.test(id) ||
        !listedId ||
        seenIds.has(listedId) ||
        !MANAGED_VPS_CONTAINER_NAME.test(name) ||
        seenNames.has(name) ||
        !labels ||
        typeof labels !== "object" ||
        (labels as Record<string, unknown>)[VPS_MANAGED_LABEL] !== "1" ||
        (labels as Record<string, unknown>)[VPS_CONTAINER_LABEL] !== name
      ) {
        throw new Error("the VPS returned a managed container whose identity could not be verified");
      }
      const owner = ownerByName.get(name);
      const environmentLabel = (labels as Record<string, unknown>)[VPS_ENVIRONMENT_LABEL];
      seenIds.add(listedId);
      seenNames.add(name);
      // Another installation may share this daemon: never return an id that would make its container removable.
      if (environmentLabel !== vpsEnvironmentId() && !(environmentLabel === undefined && owner)) {
        continue;
      }
      containerIds.set(name, id);
      instances.push({
        name,
        state: managedVpsState(detail.State?.Status, detail.State?.Running),
        vpsAlias: alias,
        ownerBotId: owner?.botId ?? null,
        ownerName: owner?.name ?? null,
        orphaned: !owner,
        inUse: owner?.inUse === true,
      });
    }
    if (seenIds.size !== ids.length) {
      throw new Error("the VPS returned an incomplete managed-container inventory");
    }
    return { available: true, problem: null, instances, containerIds };
  } catch (error) {
    return inventoryFailure(alias, error);
  }
}

export async function listManagedVpsComputers(
  cfg: AppConfig,
  owners: ManagedVpsOwner[],
  runner: VpsCommandRunner = defaultRunner,
  vpsAliases?: string[],
): Promise<ManagedVpsInventory> {
  const defaultAlias = vpsSshAlias(snapshotVpsConfig(cfg));
  const scanning = [...new Set((vpsAliases?.length ? vpsAliases : defaultAlias ? [defaultAlias] : []).filter(isValidSshAlias))];
  if (scanning.length === 0) {
    return { configured: false, available: false, vpsAliases: [], problem: null, instances: [] };
  }
  // Concurrently: one dead host must not delay the others behind its timeouts. Promise.all keeps
  // alias order, so the aggregate below matches the old serial loop exactly.
  const scans = await Promise.all(scanning.map((alias) => scanManagedVpsAlias(alias, owners, runner)));
  const problem = scans.find((scan) => !scan.available)?.problem ?? null;
  const instances = scans.flatMap((scan) => scan.instances).sort((left, right) =>
    Number(left.orphaned) - Number(right.orphaned) ||
    (left.ownerName ?? left.name).localeCompare(right.ownerName ?? right.name) ||
    left.vpsAlias.localeCompare(right.vpsAlias),
  );
  return { configured: true, available: scans.every((scan) => scan.available), vpsAliases: scanning, problem, instances };
}

/** Ownership labels every managed VPS container carries. */
function vpsOwnershipLabels(containerName: string): string[] {
  return [`${VPS_MANAGED_LABEL}=1`, `${VPS_CONTAINER_LABEL}=${containerName}`, `${VPS_ENVIRONMENT_LABEL}=${vpsEnvironmentId()}`, `${VPS_VIEWER_LABEL}=${VIEWER_VERSION}`];
}

/** A desktop Tako made, safe in every way but made from another image: replacing it on its home volume keeps its saved
 * files and sign-ins, so it happens by itself. */
export function vpsDesktopReplaceable(status: Pick<VpsComputerStatus, "keepsFiles" | "managed" | "container" | "imageMatches" | "network" | "mounts" | "security">): boolean {
  return status.keepsFiles && status.managed && status.container !== "missing" && !status.imageMatches &&
    status.network === "private" && status.mounts === "none" && status.security === "hardened";
}

/** The old desktop's name while its replacement starts: put back if the new one fails, removed once it is up. */
export function previousDesktopName(containerName: string): string {
  return `${containerName}-previous`;
}

/** The ownership labels are the only gate for ending a container: an unsafe or older one must be endable too. */
function requireManaged(status: VpsComputerStatus): void {
  if (!status.managed) {
    throw Object.assign(new Error("The VPS container name is occupied by a container Tako did not create: remove it on the VPS yourself"), { status: 409 });
  }
}

function assertUsableContainer(status: VpsComputerStatus) {
  if (
    !status.image ||
    !status.imageMatches ||
    !status.managed ||
    status.network !== "private" ||
    status.mounts !== "none" ||
    status.security !== "hardened"
  ) {
    throw Object.assign(new Error(status.problem ?? "The existing VPS container is unsafe or incompatible"), {
      status: 409,
    });
  }
}

async function waitForVpsReady(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner,
  budgetMs = 60_000,
): Promise<VpsComputerStatus> {
  const alias = vpsSshAlias(cfg);
  const deadline = Date.now() + budgetMs;
  let budgetExpired = false;
  const boundedRunner: VpsCommandRunner = async (args, options = {}) => {
    const remaining = deadline - Date.now() - COMMAND_TIMEOUT_KILL_GRACE_MS;
    if (remaining <= 0) {
      budgetExpired = true;
      throw new Error("VPS desktop readiness timed out");
    }
    try {
      return await runner(args, { ...options, timeoutMs: Math.min(options.timeoutMs ?? 120_000, remaining) });
    } catch (error) {
      if (Date.now() >= deadline - COMMAND_TIMEOUT_KILL_GRACE_MS) budgetExpired = true;
      throw error;
    }
  };
  if (!alias) return computeVpsComputerStatus(cfg, botId, boundedRunner);
  const inspect = (reuseProbe = false) => computeVpsComputerStatus(cfg, botId, boundedRunner,
    { probe: false, ...(reuseProbe ? { reuseProbeWithinMs: JOIN_REUSES_PROBE_MS } : {}) });
  const status = await pollVpsReadiness({
    deadline: deadline - COMMAND_TIMEOUT_KILL_GRACE_MS, expired: () => budgetExpired, inspect,
    waitAndProbe: async (status, waitMs) => {
      const key = `${alias}:${status.container_name}`;
      verifiedDesktops.delete(key);
      await boundedRunner(vpsDockerArgs(alias, desktopProbeOn(status.container_id!, waitMs)), { timeoutMs: waitMs + 1_000 });
      verifiedDesktops.set(key, { containerId: status.container_id!, startedAt: status.container_started_at, at: Date.now() });
    },
  });
  if (budgetExpired) return {
    ...status,
    ready: false,
    desktopReady: false,
    desktop_error: "VPS desktop readiness timed out",
    problem: "The VPS desktop did not become ready in time; retry when the connection recovers",
  };
  return status;
}

async function withVpsLifecycleLock<T>(key: string, operation: () => Promise<T>, acquireTimeoutMs = LOCK_ACQUIRE_TIMEOUT_MS): Promise<T> {
  const previous = lifecycleLocks.get(key);
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  lifecycleLocks.set(key, current);
  if (previous) {
    let acquireTimer: ReturnType<typeof setTimeout> | undefined;
    const acquired = await Promise.race([
      previous.then(() => true),
      new Promise<boolean>((resolve) => {
        acquireTimer = setTimeout(() => resolve(false), acquireTimeoutMs);
        acquireTimer.unref?.();
      }),
    ]);
    if (acquireTimer) clearTimeout(acquireTimer);
    if (!acquired) {
      // This slot opens only when the holder's does, so a later caller never runs beside the long operation.
      void previous.then(() => {
        release();
        if (lifecycleLocks.get(key) === current) lifecycleLocks.delete(key);
      });
      throw Object.assign(new Error("the VPS is being prepared: try again shortly"), { status: 409 });
    }
  }
  try {
    return await operation();
  } finally {
    release();
    if (lifecycleLocks.get(key) === current) lifecycleLocks.delete(key);
  }
}

function vpsLockKey(cfg: AppConfig, botId: string): string | null {
  const alias = vpsSshAlias(cfg);
  return alias ? `${alias}:${vpsContainerName(botId)}` : null;
}

export async function removeManagedVpsComputer(
  cfg: AppConfig,
  owners: ManagedVpsOwner[],
  containerName: string,
  confirmName: string,
  runner: VpsCommandRunner = defaultRunner,
): Promise<{ removed: true; name: string }> {
  cfg = snapshotVpsConfig(cfg);
  const alias = vpsSshAlias(cfg);
  if (!alias) {
    throw Object.assign(new Error("VPS is not configured: add an SSH config alias in Settings → Models → API keys"), { status: 409 });
  }
  if (!MANAGED_VPS_CONTAINER_NAME.test(containerName)) {
    throw Object.assign(new Error("invalid managed VPS computer name"), { status: 400 });
  }
  const key = `${alias}:${containerName}`;
  return withVpsLifecycleLock(key, async () => {
    invalidateVpsStatus(key);
    const scan = await scanManagedVpsAlias(alias, owners, runner);
    if (!scan.available) {
      throw Object.assign(new Error(scan.problem ?? "VPS computer inventory is unavailable"), { status: 503 });
    }
    const instance = scan.instances.find((candidate) => candidate.name === containerName);
    if (!instance) throw Object.assign(new Error("managed VPS computer not found"), { status: 404 });
    if (instance.inUse) {
      throw Object.assign(new Error("this VPS computer is in use: stop its bot's work first"), { status: 409 });
    }
    if (confirmName !== instance.name) {
      throw Object.assign(new Error("confirmation no longer matches this VPS computer: refresh and try again"), { status: 400 });
    }

    const containerId = scan.containerIds.get(instance.name);
    if (!containerId || !FULL_CONTAINER_ID.test(containerId)) {
      throw Object.assign(new Error("the VPS computer identity could not be revalidated"), { status: 409 });
    }
    try {
      // The immutable ID, not the name: a same-name replacement must not receive this removal.
      const docker: DockerCall = (args, timeoutMs) => runner(vpsDockerArgs(alias, args), { timeoutMs });
      const removeContainer = async () => {
        try { await docker(["rm", "-f", containerId], 60_000); }
        catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const missing = /^(?:Error(?: response from daemon)?:\s*)?No such (?:object|container):\s*([a-f0-9]{64})$/i.exec(message.trim());
          if (missing?.[1]?.toLowerCase() !== containerId.toLowerCase()) throw error;
        }
      };
      await removeContainer().catch(async () => {
        await forceStopContainer(docker, containerId);
        await removeContainer();
      });
    } catch (error) {
      invalidateVpsStatus(key);
      const detail = (error instanceof Error ? error.message : String(error))
        .replace(/[\r\n\t]+/g, " ")
        .trim()
        .slice(0, 200);
      throw Object.assign(
        new Error(`The VPS refused to remove this computer${detail ? `: ${detail}` : ""}`),
        { status: 502 },
      );
    }
    invalidateVpsStatus(key);
    viewerConnections.delete(key);
    if (instance.ownerBotId) stopDesktopTunnel(instance.ownerBotId);
    return { removed: true, name: instance.name };
  });
}

export async function vpsComputerAction(
  action: VpsLifecycleAction,
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner = defaultRunner,
  guard: { expectedContainerId?: string; stillAllowed?: () => boolean; onStarting?: () => void; onProgress?: (step: BotDesktopProgress) => void } = {},
): Promise<VpsComputerStatus> {
  cfg = snapshotVpsConfig(cfg);
  const alias = vpsSshAlias(cfg);
  if (!alias) throw Object.assign(new Error("VPS is not configured: add an SSH config alias in Settings → Models → API keys"), { status: 409 }); const preparing = action === "provision" || action === "start" ? prepareHostForDesktop(alias) : null; if (preparing) await preparing;
  const key = `${alias}:${vpsContainerName(botId)}`;
  const pending = action === "provision" ? pendingProvisions.get(key) : undefined;
  if (pending) return pending;
  const requireAllowed = () => {
    if (guard.stillAllowed?.() === false) throw Object.assign(new Error("This VPS computer action was cancelled"), { status: 409, code: "vps_action_cancelled" });
  };
  const guardedRunner: VpsCommandRunner = (args, options) => { requireAllowed(); return runner(args, options); };
  const operation = async () => {
    requireAllowed();
    invalidateVpsStatus(key);
    verifiedDesktops.delete(key);
    try {
      const before = await computeVpsComputerStatus(cfg, botId, runner);
      requireAllowed();
      if (!before.daemonUp) throw Object.assign(new Error(before.problem ?? "Docker over SSH is not reachable"), { status: 409 });
      if (guard.expectedContainerId !== undefined && before.container_id !== guard.expectedContainerId) {
        throw Object.assign(new Error("The VPS computer changed before this action"), { status: 409, code: "vps_container_changed" });
      }
      if (action === "provision" && before.ready) return before;
      if (action === "update" && !before.outdated) return before;
      if (action !== "provision" || before.container !== "running") stopDesktopTunnel(botId);
      const run = (args: string[], timeoutMs = 2 * 60_000) => guardedRunner(vpsDockerArgs(alias, args), { timeoutMs });

      const containerRef = before.container_id ?? before.container_name;
      const admit = <T>(start: (limits: VpsDesktopLimits) => Promise<T>) => admitVpsDesktop({ alias, containerName: before.container_name, shared: botId.startsWith("computer_"),
        local: isThisServerVps(alias), environmentId: vpsEnvironmentId(), docker: (args, timeoutMs) => run(args, timeoutMs), requireAllowed }, start);
      const wake = () => admit(limits => run(desktopUpdateArgs(containerRef, limits), 30_000).catch(() => {}).then(() => run(["start", containerRef])));
      const provision = (onProgress = guard.onProgress, beforeCreate?: () => Promise<void>) => provisionBotDesktop((args, timeoutMs) => run(args, timeoutMs), {
        containerName: before.container_name, imageId: before.image ? before.image_id : null, hostKey: alias,
        labels: vpsOwnershipLabels(before.container_name), viewerSecret: randomBytes(18).toString("base64url"), onProgress, admit, beforeCreate,
      });
      if (before.outdated && action !== "stop" && action !== "remove") {
        if (action !== "update") {
          guard.onStarting?.();
          guard.onProgress?.("building");
        }
        try {
          await replaceOutdatedDesktop(before, containerRef, {
            run, restore: (args) => runner(vpsDockerArgs(alias, args), { timeoutMs: 2 * 60_000 }),
            provision: async (beforeCreate) => {
              await provision((step) => { if (step === "strict") guard.onProgress?.(step); }, beforeCreate);
              await run(desktopProbeOn(before.container_name, REPLACEMENT_STARTS_WITHIN_MS), REPLACEMENT_STARTS_WITHIN_MS + 15_000);
            },
          });
        } catch (error) {
          if (action !== "update" && (error as { code?: unknown }).code !== "vps_action_cancelled") guard.onProgress?.("unchanged");
          throw error;
        }
        // the background update leaves the new desktop asleep (nothing could use the old one); the next wake starts it
        if (action === "update") {
          await run(["stop", before.container_name]).catch(() => {});
          return await computeVpsComputerStatus(cfg, botId, runner);
        }
      } else if (action === "provision") {
        if (before.container === "missing" || before.container === "stopped") guard.onStarting?.();
        if (before.container === "missing") await provision();
        else {
          assertUsableContainer(before);
          if (before.container === "stopped") await wake();
        }
      } else if (action === "start") {
        if (before.container === "missing") throw Object.assign(new Error("No VPS container exists for this bot"), { status: 409 });
        if (before.container === "running") throw Object.assign(new Error("The VPS container is already running"), { status: 409 });
        assertUsableContainer(before);
        guard.onStarting?.();
        await wake();
      } else if (action === "remove") {
        if (before.container === "missing") return before;
        requireManaged(before);
        await run(["rm", "-f", containerRef]);
        return await computeVpsComputerStatus(cfg, botId, runner);
      } else {
        if (before.container !== "running") throw Object.assign(new Error("The VPS container is not running"), { status: 409 });
        requireManaged(before);
        await forceStopContainer(run, containerRef);
      }
      return await (action === "stop" ? computeVpsComputerStatus(cfg, botId, runner) : waitForVpsReady(cfg, botId, guardedRunner));
    } finally {
      invalidateVpsStatus(key);
    }
  };
  // fetched before the update takes the lock: the old desktop's own state stays readable during the download
  if (action === "update") await prefetchUpdateImage(cfg, botId, alias, guardedRunner);
  // a wake behind the background update waits for it (only the swap, seconds), then starts the new desktop
  const updating = pendingUpdates.get(key);
  if (updating && action !== "update") await updating.catch(() => {});
  else if (updating) return updating;
  const preparation = withVpsLifecycleLock(key, operation, action === "provision" || action === "update" ? PREPARATION_LOCK_TIMEOUT_MS : LOCK_ACQUIRE_TIMEOUT_MS);
  const registry = action === "provision" ? pendingProvisions : action === "update" ? pendingUpdates : null;
  registry?.set(key, preparation);
  try { return await preparation; }
  finally { if (registry?.get(key) === preparation) registry.delete(key); }
}

async function prefetchUpdateImage(cfg: AppConfig, botId: string, alias: string, runner: VpsCommandRunner): Promise<void> {
  const status = await computeVpsComputerStatus(cfg, botId, runner, { probe: false });
  if (!status.daemonUp || !status.outdated || status.image) return;
  await fetchBotDesktopImage((args, timeoutMs) => runner(vpsDockerArgs(alias, args), { timeoutMs: timeoutMs ?? 2 * 60_000 }), alias);
}

/**
 * Swaps an outdated bot desktop for one from the current image on the same home volume. The new image is pulled (or built)
 * first, while the old desktop is untouched; only then is the old one stopped and set aside under another name. If the new
 * one does not come up the old one is put back as it was, so a failed update loses nothing and is tried again later.
 */
export async function replaceOutdatedDesktop(
  before: Pick<VpsComputerStatus, "container_name" | "container" | "sshAlias">,
  containerRef: string,
  io: {
    run(args: string[], timeoutMs?: number): Promise<unknown>;
    /** unguarded: putting the old desktop back must happen even when the turn that asked has ended */
    restore(args: string[]): Promise<unknown>;
    provision(beforeCreate: () => Promise<void>): Promise<unknown>;
  },
): Promise<void> {
  const name = before.container_name, previous = previousDesktopName(name), key = `${before.sshAlias}:${name}`;
  let setAside = false;
  updatingDesktops.add(key);
  invalidateVpsStatus(key);
  try {
    await io.provision(async () => {
      // a copy left by an update whose put-back failed is no one's computer any more: the bot's own is the live one
      await io.run(["rm", "-f", previous], 60_000).catch(() => {});
      if (before.container === "running") await io.run(["stop", containerRef], 60_000);
      await io.run(["rename", containerRef, previous], 30_000);
      setAside = true;
    });
  } catch (error) {
    if (setAside) {
      await io.restore(["rm", "-f", name]).catch(() => {});
      await io.restore(["rename", previous, name]).catch(() => {});
    }
    throw error;
  } finally {
    updatingDesktops.delete(key);
    invalidateVpsStatus(key);
  }
  await io.run(["rm", "-f", previous], 60_000).catch(() => {});
}

export async function reuseVps(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner = defaultRunner,
): Promise<VpsComputerStatus | null> {
  const status = await inspectVpsForAuto(cfg, botId, runner);
  return status.ready ? status : null;
}

/** Auto inspections in flight: a turn joins one unless a start or stop has queued behind it. */
const pendingAutoInspections = new Map<string, { inspection: Promise<VpsComputerStatus>; lock?: Promise<void>; runner: VpsCommandRunner }>();

export async function inspectVpsForAuto(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner = defaultRunner,
): Promise<VpsComputerStatus> {
  cfg = snapshotVpsConfig(cfg);
  const key = vpsLockKey(cfg, botId);
  if (!key) return computeVpsComputerStatus(cfg, botId, runner);
  // never queue behind a background update for minutes: the status says it is updating, and a wake waits for it
  if (pendingUpdates.has(key)) return computeVpsComputerStatus(cfg, botId, runner, { probe: false });
  const pending = pendingAutoInspections.get(key);
  if (pending && pending.runner === runner && lifecycleLocks.get(key) === pending.lock) return pending.inspection;
  const inspection = withVpsLifecycleLock(key, () => computeVpsComputerStatus(cfg, botId, runner, { reuseProbeWithinMs: JOIN_REUSES_PROBE_MS }), PREPARATION_LOCK_TIMEOUT_MS);
  // withVpsLifecycleLock queues synchronously, so the newest lock slot is this inspection's own.
  const entry = { inspection, lock: lifecycleLocks.get(key), runner };
  pendingAutoInspections.set(key, entry);
  try { return await inspection; }
  finally { if (pendingAutoInspections.get(key) === entry) pendingAutoInspections.delete(key); }
}

/** The loopback URL carries the container password in its fragment, which is never sent over HTTP. */
export async function vpsComputerJoin(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner = defaultRunner,
  remoteViewer = false,
  screen?: VpsScreenConnection,
  /** Only the picture: a computer still waking opens its viewer once the container runs, before its desktop answers. */
  picture = false,
): Promise<{ joinUrl: string; state: "running" }> {
  cfg = snapshotVpsConfig(cfg);
  const alias = vpsSshAlias(cfg);
  if (!alias) throw Object.assign(new Error("VPS is not configured"), { status: 409 });

  requireLiveScreen(botId, screen);
  const tunnelKey = screenKey(botId, screen);
  // Always re-inspect: a cached IP or password may predate a container replacement.
  invalidateVpsStatus(`${alias}:${vpsContainerName(botId)}`);
  const status = await computeVpsComputerStatus(cfg, botId, runner, picture ? { probe: false } : { reuseProbeWithinMs: JOIN_REUSES_PROBE_MS });
  requireLiveScreen(botId, screen);
  if (screen && status.container_id !== screen.containerId) throw Object.assign(new Error("The independent screen container changed"), { status: 409 });
  if (!status.ready && !(picture && readinessCanImprove(status))) {
    stopDesktopTunnel(tunnelKey);
    throw Object.assign(new Error(status.problem ?? "The VPS computer is not ready"), { status: 409 });
  }
  const connection = viewerConnections.get(`${alias}:${status.container_name}`);
  if (!connection) {
    throw Object.assign(
      new Error("This VPS computer predates secure live desktop access: replace its managed container once"),
      { status: 409 },
    );
  }

  const identity = JSON.stringify([alias, status.container_id, connection.privateIp, screen?.target.viewerPort ?? INTERNAL_VIEWER_PORT]);
  const existing = desktopTunnels.get(tunnelKey);
  if (existing && existing.link.alive() && existing.identity === identity) {
    if (!remoteViewer) existing.localViewer = true;
    if (!existing.viewers || existing.localViewer) {
      clearTimeout(existing.expiry);
      existing.expiry = setTimeout(() => stopDesktopTunnel(tunnelKey), existing.localViewer ? NATIVE_VIEWER_LIFETIME_MS : REMOTE_VIEWER_GRACE_MS);
      existing.expiry.unref();
    }
    return { joinUrl: existing.joinUrl, state: "running" };
  }
  stopDesktopTunnel(tunnelKey);

  const link = isThisServerVps(alias)
    ? await forwardViewer(connection.privateIp, undefined, screen?.target.viewerPort)
    : await sshViewer(alias, (localPort, configPath) => vpsSshTunnelArgs(alias, localPort, connection.privateIp, configPath, screen?.target.viewerPort), (gone) => {
      const active = desktopTunnels.get(tunnelKey);
      if (active?.link === gone) {
        invalidateVpsStatus(`${alias}:${vpsContainerName(botId)}`);
        clearTimeout(active.expiry);
        desktopTunnels.delete(tunnelKey);
      }
    });
  try { requireLiveScreen(botId, screen); } catch (error) { link.stop(); throw error; }
  const joinUrl = `http://127.0.0.1:${link.port}/vnc.html#autoconnect=true&resize=scale&password=${encodeURIComponent(connection.password)}`;
  const expiry = setTimeout(() => stopDesktopTunnel(tunnelKey), remoteViewer ? REMOTE_VIEWER_GRACE_MS : NATIVE_VIEWER_LIFETIME_MS);
  expiry.unref?.();
  desktopTunnels.set(tunnelKey, { link, joinUrl, identity, expiry, viewers: 0, localViewer: !remoteViewer });
  return { joinUrl, state: "running" };
}

/** Loopback CDP for one running bot desktop; the optional container id pins a turn to the computer it mounted. */
export async function vpsBoxChrome(cfg: AppConfig, botId: string, expectedContainerId?: string, runner: VpsCommandRunner = defaultRunner, screen?: VpsScreenConnection): Promise<string | null> {
  const alias = vpsSshAlias(snapshotVpsConfig(cfg));
  requireLiveScreen(botId, screen);
  const cacheKey = screenKey(botId, screen);
  const known = boxChromes.get(cacheKey);
  if (!alias) { known?.close(); boxChromes.delete(cacheKey); return null; }
  const status = await vpsComputerStatus(cfg, botId, runner);
  requireLiveScreen(botId, screen);
  const containerId = status.container_id;
  if (!status.ready || !containerId || (expectedContainerId !== undefined && containerId !== expectedContainerId)) {
    known?.close();
    boxChromes.delete(cacheKey);
    return null;
  }
  if (known?.alias === alias && known.containerId === containerId) return known.url;
  known?.close();
  boxChromes.delete(cacheKey);
  if (screen) await ensureVpsScreenBrowser(runner, alias, containerId, screen.target, { requireLive: () => requireLiveScreen(botId, screen) });
  const relayEnv = isThisServerVps(alias) ? process.env : { ...process.env, PATH: augmentedPath() };
  const ssh = await sshForConnection(DATA_DIR, alias);
  const relayCommand = vpsDockerCommand(vpsDockerArgs(alias, boxChromeExecArgs(containerId, screen?.target)), ssh.config);
  const opened = await boxChromeRelay(() => spawn(relayCommand.command, relayCommand.args, {
    shell: false, stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env: relayEnv,
  }), () => {
    invalidateVpsStatus(`${alias}:${vpsContainerName(botId)}`);
    evictVpsBoxChrome(cacheKey, relay.url);
  }).catch((error: unknown) => { ssh.removeLogin(); throw error; });
  const relay = { url: opened.url, close: () => { opened.close(); ssh.removeLogin(); } };
  try { requireLiveScreen(botId, screen); } catch (error) { relay.close(); throw error; }
  const current = boxChromes.get(cacheKey);
  if (current && current.alias === alias && current.containerId === containerId) { relay.close(); return current.url; }
  current?.close();
  boxChromes.set(cacheKey, { alias, containerId, ...relay });
  return relay.url;
}

/** agent-desktop on one screen of a running VPS computer, for the computer calls of the turn that holds `sshConfig`. */
export function vpsDesktop(alias: string, computer: { containerId: string; startedAt?: string }, sshConfig: string | null, screen?: VpsScreenConnection): AwakeComputer {
  if (!CONTAINER_ID.test(computer.containerId)) throw new Error("invalid VPS computer identity");
  const on = (args: string[]) => vpsDockerArgs(alias, args);
  return {
    id: [alias, computer.containerId, computer.startedAt, screen?.target.generation].join(" "),
    program: {
      ...vpsDockerCommand(on(desktopProgramOn(computer.containerId, screen?.target, ["-i"])), sshConfig),
      env: dockerEnv(),
      realMouse: "always",
      sessionName: "tako",
      forget: (session) => { defaultRunner(on(forgetSessionOn(computer.containerId, screen?.target, session)), { timeoutMs: 15_000 }).catch(() => {}); },
    },
  };
}

export async function vpsComputerScreenshot(
  cfg: AppConfig,
  botId: string,
  runner: VpsCommandRunner = defaultRunner,
  screen?: VpsScreenConnection,
): Promise<VpsScreenshot> {
  cfg = snapshotVpsConfig(cfg);
  const alias = vpsSshAlias(cfg);
  if (!alias) throw Object.assign(new Error("VPS is not configured"), { status: 409 });
  const key = `${alias}:${vpsContainerName(botId)}`;
  requireLiveScreen(botId, screen);
  const pendingKey = screenKey(key, screen);
  const pending = pendingScreenshots.get(pendingKey);
  if (pending) return pending;
  const cacheable = runner === defaultRunner;
  const workDeadline = Date.now() + SCREENSHOT_BUDGET_MS;
  let budgetExpired = false;
  const timeoutError = () => Object.assign(new Error("The VPS screen preview timed out. Retry the preview when the connection recovers."), { status: 504 });
  // Await the runner's termination grace: racing it would release the lock before cleanup.
  const boundedRunner: VpsCommandRunner = async (args, options = {}) => {
    const remaining = workDeadline - Date.now() - COMMAND_TIMEOUT_KILL_GRACE_MS;
    if (remaining <= 0) { budgetExpired = true; throw timeoutError(); }
    try {
      const result = await runner(args, { ...options, timeoutMs: Math.min(options.timeoutMs ?? 120_000, remaining) });
      if (Date.now() >= workDeadline) { budgetExpired = true; throw timeoutError(); }
      return result;
    } catch (error) {
      if (Date.now() >= workDeadline - COMMAND_TIMEOUT_KILL_GRACE_MS) budgetExpired = true;
      throw budgetExpired ? timeoutError() : error;
    }
  };
  const capture = withVpsLifecycleLock(key, async () => {
    const cached = cacheable ? statusCache.get(key) : undefined;
    const pendingStatus = cacheable ? pendingStatuses.get(key) : undefined;
    let statusTimer: ReturnType<typeof setTimeout> | undefined;
    const status =
      cached && cached.expiresAt > Date.now()
        ? cached.status
        : pendingStatus
          ? await Promise.race([
            pendingStatus,
            new Promise<never>((_resolve, reject) => {
              statusTimer = setTimeout(() => {
                invalidateVpsStatus(key);
                reject(timeoutError());
              }, Math.max(0, workDeadline - Date.now()));
              statusTimer.unref?.();
            }),
          ]).finally(() => { if (statusTimer) clearTimeout(statusTimer); })
          : await computeVpsComputerStatus(cfg, botId, boundedRunner);
    if (budgetExpired) {
      if (cacheable) statusCache.delete(key);
      throw timeoutError();
    }
    if (screen && status.container_id !== screen.containerId) throw Object.assign(new Error("The independent screen container changed"), { status: 409 });
    if (!status.ready) {
      if (cacheable) statusCache.delete(key);
      throw Object.assign(new Error(status.problem ?? "The VPS computer is not ready"), { status: 409 });
    }
    const containerRef = status.container_id ?? status.container_name;
    // The ref goes straight into docker argv: revalidate it.
    if (!CONTAINER_ID.test(containerRef) && !CONTAINER_NAME.test(containerRef)) {
      throw Object.assign(new Error("the VPS container reference is malformed"), { status: 409 });
    }
    requireLiveScreen(botId, screen);
    let frame: VpsScreenshot;
    try {
      const encoded = (await boundedRunner(vpsDockerArgs(alias, desktopPictureOn(containerRef, screen?.target)), { timeoutMs: 30_000 })).stdout.trim();
      const checked = wholeScreenshot(Buffer.from(encoded, "base64"));
      if (!checked.ok) throw Object.assign(new Error("The VPS computer returned an incomplete picture of its screen"), { status: 502 });
      frame = { png: encoded, format: checked.mime === "image/jpeg" ? "jpeg" : "png" };
    } catch (error) {
      if (cacheable) statusCache.delete(key);
      throw error;
    }
    if (cacheable) statusCache.set(key, { status, expiresAt: Date.now() + STATUS_CACHE_TTL_MS });
    requireLiveScreen(botId, screen);
    return frame;
  });
  pendingScreenshots.set(pendingKey, capture);
  try { return await capture; }
  finally { if (pendingScreenshots.get(pendingKey) === capture) pendingScreenshots.delete(pendingKey); }
}
