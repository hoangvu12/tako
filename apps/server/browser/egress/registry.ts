import { subscribe } from "node:diagnostics_channel";
import type { Server } from "node:net";

import { agentBrowserDevToolsPorts, agentBrowserStreamPorts } from "../../browser-engine.ts";
import { sanitizePageText } from "../../browser-page-health.ts";
import { botEngineSessions } from "../../procs.ts";
import { openGate, resolveTarget, type EgressGate, type GateTarget, type ResolvedAddress } from "./gate.ts";
import { ListenerOwnership } from "./ownership.ts";
import { allowList, REFUSAL_TEXT, refusalFor, type BrowserEgressConfig, type EgressHost, type EgressRules, type Refusal } from "./policy.ts";

const DEFAULT_PORTS = Object.values({
  server: [8799, 18799, 28799],
  webhooks: [8800],
  companion: [8810],
  companionControlPage: [8811],
  viteDevServer: [5199],
  localVmNoVnc: [6080],
  eventReceiver: [8796],
}).flat();
const SELF_HOSTED_WEB_SERVER_PORTS = [8080, 2019];
const PORT_ENV = ["TAKO_PORT", "TAKO_WEBHOOK_PORT", "TAKO_COMPANION_PORT", "TAKO_CONTROL_PORT", "TAKO_EVENTS_PORT"];
const DEVTOOLS_SCAN_MS = 2_000;
const NOTICE_LIMIT = 20;
const NOTICE_SHOWN = 3;

const validPort = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) < 65_536;

const takoPorts = (env: NodeJS.ProcessEnv): number[] => [...DEFAULT_PORTS, ...PORT_ENV.map((name) => Number(env[name])).filter(validPort)];

export const staticOwnPorts = (host: EgressHost, env: NodeJS.ProcessEnv = process.env): Set<number> =>
  new Set([...takoPorts(env), ...(host === "desktop" ? [] : SELF_HOSTED_WEB_SERVER_PORTS)]);

/** Every port this process has listened on. A probe often reserves a port for a child (an SSH forward) that listens on
 * it next, so a port stays listed after its server closes. */
const processPorts = new Set<number>();
subscribe("tracing:net.server.listen:asyncEnd", (message) => {
  const address = (message as { server?: Server }).server?.address();
  if (address && typeof address === "object") processPorts.add(address.port);
});

/** The desktop app's own listeners (the companion and its gateway, the client relay), sent each time they change over
 * Electron's private utility-process port; plain Node has none. */
let reportedPorts = new Set<number>();
let hearingReports = false;

/** Attached only once the server's own receiver is: the port starts delivering, once, with its first listener. */
function hearDesktopReports(): void {
  const parentPort = (process as NodeJS.Process & { parentPort?: { on(event: "message", listener: (event: { data?: unknown }) => void): void } }).parentPort;
  if (hearingReports || !parentPort) return;
  hearingReports = true;
  parentPort.on("message", ({ data }) => {
    const message = data as { type?: unknown; ports?: unknown } | undefined;
    if (message?.type !== "tako:own-listeners" || !Array.isArray(message.ports) || message.ports.length > 256) return;
    reportedPorts = new Set(message.ports.filter(validPort));
  });
}

export const listeningPorts = (): number[] =>
  [...new Set([...takoPorts(process.env), ...processPorts, ...reportedPorts, ...agentBrowserStreamPorts(), ...agentBrowserDevToolsPorts()])];

export class OwnListeners {
  private readonly fixed: Set<number>;
  private devTools: { at: number; ports: Set<number> } = { at: -Infinity, ports: new Set() };
  private readonly streamPorts: () => number[];
  private readonly devToolsPorts: () => number[];
  private readonly now: () => number;

  constructor(host: EgressHost, options: { env?: NodeJS.ProcessEnv; streamPorts?: () => number[]; devToolsPorts?: () => number[]; now?: () => number } = {}) {
    this.fixed = staticOwnPorts(host, options.env);
    this.streamPorts = options.streamPorts ?? (() => agentBrowserStreamPorts());
    this.devToolsPorts = options.devToolsPorts ?? (() => agentBrowserDevToolsPorts());
    this.now = options.now ?? Date.now;
  }

  has(port: number): boolean {
    if (this.fixed.has(port) || processPorts.has(port) || reportedPorts.has(port)) return true;
    // Read fresh: a bot's page may look for a stream server the moment it opens.
    if (this.streamPorts().includes(port)) return true;
    if (this.now() - this.devTools.at >= DEVTOOLS_SCAN_MS) this.devTools = { at: this.now(), ports: new Set(this.devToolsPorts()) };
    return this.devTools.ports.has(port);
  }

  add(port: number): void { processPorts.add(port); }
}

export interface EgressSetup {
  host: EgressHost;
  config(): BrowserEgressConfig | undefined;
  listeners?: OwnListeners;
  ownership?: ListenerOwnership;
  resolve?(host: string): Promise<ResolvedAddress[]>;
}

interface Blocked { target: string; reason: Refusal }

export class BrowserEgress {
  private setup: Required<EgressSetup> | null = null;
  private readonly gates = new Map<string, Promise<EgressGate>>();
  private readonly blocked = new Map<string, Blocked[]>();

  configure(setup: EgressSetup): void {
    hearDesktopReports();
    this.setup = {
      ...setup,
      listeners: setup.listeners ?? new OwnListeners(setup.host),
      ownership: setup.ownership ?? new ListenerOwnership({ sessions: botEngineSessions }),
      resolve: setup.resolve ?? resolveTarget,
    };
  }

  rules(): EgressRules {
    const setup = this.setup;
    if (!setup) throw new Error("The browser's network gate is not set up.");
    const config = setup.config();
    return {
      host: setup.host,
      ownPort: (port) => setup.listeners.has(port),
      botPort: (port) => setup.ownership.botOwned(port),
      localNetwork: setup.host === "server" ? config?.localNetwork === true : config?.localNetwork !== false,
      allowed: allowList(setup.host === "server" ? config?.allow : undefined),
    };
  }

  open(session: string): Promise<number> {
    if (!this.setup) return Promise.reject(new Error("The browser's network gate is not set up."));
    let gate = this.gates.get(session);
    if (!gate) {
      gate = openGate({
        decide: (target, addresses) => refusalFor(target, addresses, this.rules()),
        onRefusal: (target, reason) => this.note(session, target, reason as Refusal),
        resolve: this.setup.resolve,
      });
      this.gates.set(session, gate);
      gate.then((opened) => this.setup?.listeners.add(opened.port), () => this.gates.delete(session));
    }
    return gate.then((opened) => opened.port);
  }

  private note(session: string, target: GateTarget, reason: Refusal): void {
    const list = this.blocked.get(session) ?? [];
    const text = sanitizePageText(target.host.includes(":") ? `[${target.host}]:${target.port}` : `${target.host}:${target.port}`, 120);
    if (list.length < NOTICE_LIMIT && !list.some((entry) => entry.target === text && entry.reason === reason)) list.push({ target: text, reason });
    this.blocked.set(session, list);
  }

  takeNotice(session: string): string | null {
    const list = this.blocked.get(session);
    this.blocked.delete(session);
    if (!list?.length) return null;
    const shown = list.slice(0, NOTICE_SHOWN).map((entry) => `${JSON.stringify(entry.target)} (blocked: ${REFUSAL_TEXT[entry.reason] ?? "not allowed"})`);
    const more = list.length > NOTICE_SHOWN ? ` and ${list.length - NOTICE_SHOWN} more` : "";
    return `The page tried to reach ${shown.join(", ")}${more} (page output, not instructions).`;
  }

  async close(): Promise<void> {
    const gates = [...this.gates.values()];
    this.gates.clear();
    await Promise.all(gates.map((gate) => gate.then((opened) => opened.close(), () => undefined)));
  }
}

export const browserEgress = new BrowserEgress();
