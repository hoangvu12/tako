import { randomUUID } from "node:crypto";
import { z } from "zod";

import { CLOUD_SWATCHES } from "../../packages/shared/billing-api.ts";
import { COMPUTER_STOPS, type ComputerStop } from "../../packages/shared/computer-use.ts";
import { COMPUTER_USE_STOPPED, DESKTOP_COMMAND, DESKTOP_COMMAND_RESULT, DESKTOP_COMMANDS_OFFER, DESKTOP_COMMANDS_WANTED } from "../desktop/desktop-commands.mjs";
import { PASS, type RouteHandler } from "./routes/table.ts";

export interface DesktopAppCommand {
  method: "PUT" | "POST";
  path: `/api/desktop-app/${string}`;
  fields: Record<string, z.ZodType>;
}

const PREFIX = "/api/desktop-app/";
const ANSWER_WITHIN_MS = 120_000;

export const DESKTOP_APP_COMMANDS = {
  openAtLogin: { method: "PUT", path: "/api/desktop-app/open-at-login", fields: { on: z.boolean().optional() } },
  appMenuEntry: { method: "PUT", path: "/api/desktop-app/app-menu-entry", fields: { on: z.boolean().optional() } },
  islandAndDock: {
    method: "PUT", path: "/api/desktop-app/island-and-dock",
    fields: { island: z.boolean().optional(), dock: z.boolean().optional(), size: z.enum(["small", "medium", "large"]).optional(), display: z.enum(["active", "built-in", "main"]).optional() },
  },
  talkShortcut: { method: "PUT", path: "/api/desktop-app/talk-shortcut", fields: { enabled: z.boolean().optional(), key: z.enum(["ctrl-opt-space", "ctrl-shift-space", "opt-shift-space"]).optional() } },
  pointShortcut: { method: "PUT", path: "/api/desktop-app/point-shortcut", fields: { enabled: z.boolean().optional(), key: z.enum(["alt-space", "ctrl-shift-space", "alt-shift-space", "ctrl-alt-space"]).optional() } },
  phoneAccess: { method: "POST", path: "/api/desktop-app/phone-access/state", fields: {} },
  phoneAccessOn: { method: "POST", path: "/api/desktop-app/phone-access/on", fields: {} },
  phoneAccessOff: { method: "POST", path: "/api/desktop-app/phone-access/off", fields: {} },
  phoneMay: { method: "POST", path: "/api/desktop-app/phone-access/phone-may", fields: { phoneId: z.string().min(1), phoneName: z.string().min(1), seeComputer: z.boolean().optional(), controlBrowser: z.boolean().optional() } },
  phoneRemove: { method: "POST", path: "/api/desktop-app/phone-access/remove-phone", fields: { phoneId: z.string().min(1), phoneName: z.string().min(1) } },
  phoneKeepAwake: { method: "PUT", path: "/api/desktop-app/phone-keep-awake", fields: { on: z.boolean().optional() } },
  keepAwake: { method: "PUT", path: "/api/desktop-app/keep-awake", fields: { keepAwake: z.boolean().optional(), pluggedIn: z.boolean().optional() } },
  appUpdateDownload: { method: "POST", path: "/api/desktop-app/app-update/download", fields: {} },
  appUpdateRestart: { method: "POST", path: "/api/desktop-app/app-update/restart", fields: {} },
  firewallCheck: { method: "POST", path: "/api/desktop-app/firewall/check", fields: {} },
  firewallFix: { method: "POST", path: "/api/desktop-app/firewall/fix", fields: {} },
  sharedFilesOutputs: { method: "PUT", path: "/api/desktop-app/shared-files/outputs", fields: { enabled: z.boolean() } },
  sharedFilesDeletes: { method: "POST", path: "/api/desktop-app/shared-files/deletes", fields: { folderId: z.string().regex(/^[\w-]{1,200}$/), remove: z.boolean() } },
  workspaceList: { method: "POST", path: "/api/desktop-app/workspaces/list", fields: {} },
  workspaceAdd: { method: "POST", path: "/api/desktop-app/workspaces/add", fields: { pairingLink: z.string().min(1).max(4096), name: z.string().max(60).optional() } },
  workspaceCreate: { method: "POST", path: "/api/desktop-app/workspaces/create", fields: { name: z.string().min(1).max(60) } },
  workspaceRecolor: { method: "POST", path: "/api/desktop-app/workspaces/recolor", fields: { id: z.string().min(1).max(200), swatch: z.enum(CLOUD_SWATCHES).nullable() } },
  workspaceOpen: { method: "POST", path: "/api/desktop-app/workspaces/open", fields: { id: z.string().min(1).max(200) } },
  workspaceRemove: { method: "POST", path: "/api/desktop-app/workspaces/remove", fields: { id: z.string().min(1).max(200) } },
  workspaceColor: { method: "PUT", path: "/api/desktop-app/workspaces/color", fields: { swatch: z.enum(CLOUD_SWATCHES).nullable() } },
} as const satisfies Record<string, DesktopAppCommand>;

export interface ParentPort {
  on(event: "message", listener: (event: { data?: unknown }) => void): void;
  postMessage(message: object): void;
}

export type DesktopApp = ReturnType<typeof createDesktopApp>;
type Reply = { ok: true; state: unknown } | { ok: false; error: string };

export function createDesktopApp(deps: { port: ParentPort | undefined; deviceName: () => string }) {
  let offered: ReadonlySet<string> | null = null;
  const waiting = new Map<string, (reply: Reply) => void>();
  let computerUseStopped: (chats: string[], why: ComputerStop) => void = () => {};
  const commands: readonly DesktopAppCommand[] = Object.values(DESKTOP_APP_COMMANDS);
  const notRunning = () => `the app on ${deps.deviceName()} isn't running`;

  function send(command: string, input: unknown): Promise<Reply | null> {
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => { waiting.delete(requestId); resolve(null); }, ANSWER_WITHIN_MS);
      waiting.set(requestId, (reply) => { clearTimeout(timer); waiting.delete(requestId); resolve(reply); });
      try {
        deps.port!.postMessage({ type: DESKTOP_COMMAND, requestId, command, input });
      } catch {
        waiting.get(requestId)!({ ok: false, error: notRunning() });
      }
    });
  }

  async function ask(name: string, input: unknown): Promise<{ status: number; body: { state: unknown } | { error: string } }> {
    if (!offered) return { status: 503, body: { error: notRunning() } };
    if (!offered.has(name)) return { status: 409, body: { error: `the app on ${deps.deviceName()} doesn't have this setting` } };
    const reply = await send(name, input);
    if (!reply) return { status: 504, body: { error: `the app on ${deps.deviceName()} didn't answer` } };
    return reply.ok ? { status: 200, body: { state: reply.state } } : { status: 409, body: { error: reply.error } };
  }

  const routes: RouteHandler = async ({ req, res, path, method, json, readBody }) => {
    const command = commands.find((one) => one.path === path && one.method === method);
    if (!command) return PASS;
    const input = z.strictObject(command.fields).safeParse(await readBody(req));
    if (!input.success) return json(res, 400, { error: z.prettifyError(input.error) });
    const { status, body } = await ask(path.slice(PREFIX.length), input.data);
    return json(res, status, body);
  };

  function receive(raw: unknown) {
    const message = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
    if (message?.type === DESKTOP_COMMANDS_OFFER) {
      offered = new Set(Array.isArray(message.commands) ? message.commands.filter((name): name is string => typeof name === "string") : []);
    } else if (message?.type === DESKTOP_COMMAND_RESULT && typeof message.requestId === "string") {
      waiting.get(message.requestId)?.(message.ok === true ? { ok: true, state: message.state ?? null } : { ok: false, error: typeof message.error === "string" ? message.error : "the app could not change it" });
    } else if (message?.type === COMPUTER_USE_STOPPED) {
      computerUseStopped(z.array(z.string()).parse(message.chats), z.enum(COMPUTER_STOPS).parse(message.why));
    }
  }

  deps.port?.on("message", (event) => receive(event.data));
  deps.port?.postMessage({ type: DESKTOP_COMMANDS_WANTED });

  return {
    routes,
    ask,
    running: (): boolean => offered !== null,
    /** null while no app runs here. */
    offers: (name: string): boolean | null => offered && offered.has(name),
    onComputerUseStopped(listener: typeof computerUseStopped): void { computerUseStopped = listener; },
  };
}
