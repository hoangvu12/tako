import { stepContext } from "../browser-steps.ts";
import { landingSite, siteNotes, withSiteNotes } from "../browser-site-notes.ts";
import { BROWSER_UPLOAD_TOOL } from "../browser-runtime.ts";
import { BrowserUploadRefusal, uploadableFiles } from "../browser-upload.ts";
import { BATCH_TOOL } from "../browser/tools.ts";
import { builtInBrowserEnabled, type AppConfig } from "../config.ts";
import { controlRefusal, type ControlState } from "../control-client.ts";
import type { BotRecord, Store } from "../store.ts";
import { trailError } from "../trail.ts";
import type { TurnOwner } from "../turn-resources.ts";
import type { createBrowserChat } from "./browser-chat.ts";
import type { createBrowserLoops } from "./browser-loops.ts";
import type { createBrowserSeats } from "./browser-seats.ts";
import type { createBrowserHost } from "./browser.ts";
import type { createMyChromeSwitch } from "./my-chrome-switch.ts";
import { maskHeld } from "./vault-placeholders.ts";

export interface BrowserTurn extends TurnOwner { botId: string; depth: number; teamComputerId?: string; browserProfile?: string; browserSession?: string }

/** One request of the browser's tool server, as the engine's proxy sends it. */
export interface BrowserFrame { method?: unknown; params?: { name?: unknown; arguments?: Record<string, unknown> } }

type BrowserHost = Pick<ReturnType<typeof createBrowserHost>, "browserRuntime" | "browserIntegration" | "currentBrowserSession" | "uploadPaths">;

export interface BrowserCallDeps<Turn extends BrowserTurn> extends BrowserHost {
  cfg: AppConfig;
  store: Pick<Store, "bot">;
  browserSeats: ReturnType<typeof createBrowserSeats>;
  browserChat: ReturnType<typeof createBrowserChat>;
  browserLoops: ReturnType<typeof createBrowserLoops>;
  myChromeSwitch: ReturnType<typeof createMyChromeSwitch>;
  withSecrets(turn: Turn, frame: BrowserFrame): Promise<BrowserFrame>;
  requireActive(turn: Turn): void;
  mountedVps(turn: Turn): boolean;
  computerCallGate(turn: Turn, signal: AbortSignal): Promise<ControlState>;
  computerResource(turn: Turn, bot: BotRecord): string | undefined;
  botComputerControlSnapshot(botId: string, computerId?: string): { held: boolean };
  claimTurnResource(turn: TurnOwner, resource: string): boolean;
  noteVpsTurnActivity(turn: TurnOwner): void;
  liveTurn(threadId: string): string | null;
  messageFileRootsForThread(botId: string, threadId: string): string[];
  attachmentNameInThread(threadId: string, path: string): string | null;
  cloudGuestDriven(threadId: string): boolean;
  lockedThread(threadId: string): boolean;
  factLines(memoryId: string, needle: string, limit: number): string[];
}

export function createBrowserCall<Turn extends BrowserTurn>({
  cfg, store, browserRuntime, browserIntegration, currentBrowserSession, uploadPaths, browserSeats, browserChat, browserLoops, myChromeSwitch,
  withSecrets, requireActive, mountedVps, computerCallGate, computerResource, botComputerControlSnapshot, claimTurnResource, noteVpsTurnActivity, liveTurn,
  messageFileRootsForThread, attachmentNameInThread, cloudGuestDriven, lockedThread, factLines,
}: BrowserCallDeps<Turn>) {
  return async function browserCall(internalCapability: Turn, frame: BrowserFrame, signal: AbortSignal): Promise<unknown> {
    const body = await withSecrets(internalCapability, frame);
    const bot = store.bot(internalCapability.botId);
    if (!bot || bot.browser === false || bot.computer === "off" || !builtInBrowserEnabled(cfg)) {
      throw Object.assign(new Error("browser tools are not enabled for this bot"), { status: 403 });
    }
    if (body?.method !== "tools/list" && body?.method !== "tools/call") throw Object.assign(new Error("unsupported browser method"), { status: 400 });
    if (body.method === "tools/call" && mountedVps(internalCapability)) {
      const control = await computerCallGate(internalCapability, signal);
      requireActive(internalCapability);
      if (control.held) return { isError: true, content: [{ type: "text", text: controlRefusal(control) }], endsScript: true };
    }
    const moving = body.method === "tools/call" ? await myChromeSwitch.before(internalCapability, signal) : null; if (moving) return { isError: true, content: [{ type: "text", text: moving }] }; const browser = await browserIntegration(bot.id, internalCapability.browserProfile ?? bot.browserProfile, { threadId: internalCapability.threadId, generation: internalCapability.generation });
    if (!browser || browser.session !== internalCapability.browserSession) throw Object.assign(new Error("this browser profile changed; start a new turn"), { status: 409 });
    if (body.method === "tools/call") {
      const refused = await browserSeats.take(internalCapability, browser.session, signal); requireActive(internalCapability);
      if (refused) return { isError: true, content: [{ type: "text", text: refused }] };
    }
    let params = body.params;
    if (body.method === "tools/call" && params?.name === BROWSER_UPLOAD_TOOL) {
      const upload = uploadableFiles(params.arguments?.files, messageFileRootsForThread(bot.id, internalCapability.threadId));
      if ("error" in upload) return { isError: true, content: [{ type: "text", text: upload.error }] };
      const asked = params.arguments?.files as string[];
      try {
        params = { ...params, arguments: { ...params.arguments, files: await uploadPaths(upload.files.map((file, i) => ({ file, name: attachmentNameInThread(internalCapability.threadId, asked[i]!) })), browser.session, browser.spec) } };
      } catch (error) { requireActive(internalCapability); if (!(error instanceof BrowserUploadRefusal)) throw error; return { isError: true, content: [{ type: "text", text: error.message }] }; }
    }
    const result = await browserRuntime.agentRpc(browser.session, browser.spec, body.method, params, () => {
      requireActive(internalCapability);
      const current = store.bot(bot.id);
      if (!current || current.browser === false || current.computer === "off" || !builtInBrowserEnabled(cfg) ||
          currentBrowserSession(current.id, internalCapability.browserProfile ?? current.browserProfile) !== browser.session) {
        throw Object.assign(new Error("Browser access changed while connecting."), { status: 409 });
      }
      const resource = computerResource(internalCapability, current);
      if (body.method === "tools/call" && resource) {
        const snapshot = botComputerControlSnapshot(bot.id, internalCapability.teamComputerId);
        if (snapshot.held || !claimTurnResource(internalCapability, resource)) throw Object.assign(new Error("This computer is held by another person or turn; wait before browsing"), { status: 409 });
      }
      if (body.method === "tools/call" && !claimTurnResource(internalCapability, `browser:${browser.session}`)) {
        throw Object.assign(new Error("another thread is using this browser: pause browser work until that thread finishes"), { status: 409 });
      }
    }, stepContext(bot, internalCapability, () => liveTurn(internalCapability.threadId))).catch((error: unknown) => {
      if (typeof (error as { status?: unknown })?.status !== "number") trailError("browser.mcp", error, { method: body.method, call: typeof params?.name === "string" ? params.name : undefined });
      throw error;
    });
    requireActive(internalCapability); if (body.method === "tools/call") { browserSeats.used(internalCapability, browser.session); if (!(result as { isError?: boolean })?.isError) noteVpsTurnActivity(internalCapability); }
    if (body.method === "tools/call") browserChat.used(internalCapability.threadId);
    if (body.method === "tools/call" && (params?.name === "agent_browser_screenshot" || params?.name === BATCH_TOOL)) {
      browserChat.screenshot(internalCapability.threadId, internalCapability.generation, result);
    }
    const site = body.method === "tools/call" ? landingSite(params?.name, params?.arguments) : null;
    // Security: notes are read for the capability's own bot only, and never into a guest's or the Bot API's turn.
    const notes = site && bot.memoryEnabled !== false && !cloudGuestDriven(internalCapability.threadId) && !lockedThread(internalCapability.threadId)
      ? siteNotes({ memoryIds: (id) => [id], lines: factLines }, internalCapability.botId, site) : null;
    const landed = withSiteNotes(body.method === "tools/call" ? await myChromeSwitch.after(internalCapability, result, "google.com", signal) : result, notes);
    return maskHeld(body.method === "tools/call" && landed && typeof landed === "object" ? browserLoops.answer(internalCapability.threadId, String(params?.name ?? ""), params?.arguments, landed) : landed);
  };
}
