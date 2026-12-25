import { join } from "node:path";

import { stepContext } from "../browser-steps.ts";
import { landingSite, siteNotes, withSiteNotes } from "../browser-site-notes.ts";
import { BROWSER_UPLOAD_TOOL } from "../browser-runtime.ts";
import { BrowserUploadRefusal, eachUploadable, uploadableFiles } from "../browser-upload.ts";
import { BROWSER_GUIDE_TOOL, browserGuide } from "../browser/guide.ts";
import { hasOwnBrowser } from "../../../packages/shared/computers.ts";
import { withPasskeyNotice } from "../browser/passkey-notice.ts";
import type { UploadInDevice } from "../browser/open-browser/device-uploads.ts";
import { BATCH_TOOL } from "../browser/tools.ts";
import type { ToolResult } from "../computers/code-mode/script-tool.ts";
import type { ComputerTarget } from "../computers/computer-tools.ts";
import { uploadsOnComputer, type RunOnComputer } from "../computers/virtual/page-uploads.ts";
import { browserToolsEnabled, DATA_DIR, type AppConfig } from "../config.ts";
import { controlRefusal, type ControlState } from "../control-client.ts";
import { purchaseGate, purchaseRefusal } from "../purchase-gate.ts";
import type { BotRecord, Store } from "../store.ts";
import { trailError } from "../trail.ts";
import type { TurnOwner } from "../turn-resources.ts";
import type { createBrowserChat } from "./browser-chat.ts";
import type { createBrowserLoops } from "./browser-loops.ts";
import type { createBrowserSeats } from "./browser-seats.ts";
import type { createBrowserHost } from "./browser.ts";
import { maskHeld } from "./vault-placeholders.ts";

export interface BrowserTurn extends TurnOwner { botId: string; depth: number; teamComputerId?: string; browserSession?: string }

/** One request of the browser's tool server, as the engine's proxy sends it. */
export interface BrowserFrame { method?: unknown; params?: { name?: unknown; arguments?: Record<string, unknown> } }

type BrowserHost = Pick<ReturnType<typeof createBrowserHost>, "browserToolCall" | "browserIntegration" | "currentBrowserSession" | "uploadPaths">;

export interface BrowserCallDeps<Turn extends BrowserTurn> extends BrowserHost {
  cfg: AppConfig;
  store: Pick<Store, "bot">;
  browserSeats: ReturnType<typeof createBrowserSeats>;
  browserChat: ReturnType<typeof createBrowserChat>;
  browserLoops: ReturnType<typeof createBrowserLoops>;
  withSecrets(turn: Turn, frame: BrowserFrame): Promise<BrowserFrame>;
  requireActive(turn: Turn): void;
  onVirtualComputer(turn: Turn): boolean;
  wakeOrSayWhyNot(turn: Turn, signal: AbortSignal): Promise<string | null>;
  computerCallGate(turn: Turn, signal: AbortSignal): Promise<ControlState>;
  computerResource(turn: Turn, bot: BotRecord): string | undefined;
  botComputerControlSnapshot(botId: string, computerId?: string): { held: boolean };
  claimTurnResource(turn: TurnOwner, resource: string): boolean;
  noteVpsTurnActivity(turn: TurnOwner): void;
  /** The person's computer this turn works on, whose open browser its calls go to. */
  device(turn: Turn): ComputerTarget | null;
  uploadToDevice(turn: Turn, files: UploadInDevice[]): Promise<string[]>;
  computerOfBrowser(turn: Turn): Promise<RunOnComputer | null>;
  whyNotAllowed(turn: Turn): string | null;
  whyNoBrowser(turn: Turn): string | null;
  liveTurn(threadId: string): string | null;
  messageFileRootsForThread(botId: string, threadId: string): string[];
  attachmentNameInThread(threadId: string, path: string): string | null;
  cloudGuestDriven(threadId: string): boolean;
  lockedThread(threadId: string): boolean;
  factLines(memoryId: string, needle: string, limit: number): string[];
}

export function createBrowserCall<Turn extends BrowserTurn>({
  cfg, store, browserToolCall, browserIntegration, currentBrowserSession, uploadPaths, browserSeats, browserChat, browserLoops,
  withSecrets, requireActive, onVirtualComputer, wakeOrSayWhyNot, computerCallGate, computerResource, botComputerControlSnapshot, claimTurnResource, noteVpsTurnActivity, liveTurn,
  device, uploadToDevice, computerOfBrowser, whyNotAllowed, whyNoBrowser, messageFileRootsForThread, attachmentNameInThread, cloudGuestDriven, lockedThread, factLines,
}: BrowserCallDeps<Turn>) {
  const refused = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

  function askedUploads(turn: Turn, files: unknown): { files: Array<{ file: string; name: string | null }> } | { error: string } {
    const upload = uploadableFiles(files, messageFileRootsForThread(turn.botId, turn.threadId));
    if ("error" in upload) return upload;
    return { files: upload.files.map((file, i) => ({ file, name: attachmentNameInThread(turn.threadId, (files as string[])[i]!) })) };
  }

  /** Security: a path that isn't the bot's here names a file on the device, which decides about it itself. */
  function uploadsInDevice(turn: Turn, files: unknown): { files: UploadInDevice[] } | { error: string } {
    const each = eachUploadable(files, messageFileRootsForThread(turn.botId, turn.threadId));
    if ("error" in each) return each;
    const uploads: UploadInDevice[] = [];
    for (const [i, one] of each.entries()) {
      const path = (files as string[])[i]!;
      if ("file" in one) uploads.push({ file: one.file, name: attachmentNameInThread(turn.threadId, path) });
      else if (one.notHere) uploads.push({ savedThere: path });
      else return { error: one.error };
    }
    return { files: uploads };
  }

  async function onDevice(turn: Turn, target: ComputerTarget, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    const session = turn.browserSession!;
    const purchase = await purchaseRefusal(session, { name, arguments: args }, (tool, given) => target.call(tool, given, signal));
    if (purchase) return refused(purchase);
    let sent = args;
    if (name === BROWSER_UPLOAD_TOOL) {
      const upload = uploadsInDevice(turn, args.files);
      if ("error" in upload) return refused(upload.error);
      const page = await target.call("agent_browser_get_url", {}, signal);
      if (page.isError) return page;
      try { sent = { ...args, files: await uploadToDevice(turn, upload.files) }; }
      catch (error) { return refused(error instanceof Error ? error.message : String(error)); }
    }
    requireActive(turn);
    const result = await target.call(name, sent, signal);
    purchaseGate.observe(session, result);
    return withPasskeyNotice(result, "device") as ToolResult;
  }

  async function uploadsAtHome(turn: Turn, files: unknown, signal: AbortSignal): Promise<string[]> {
    const allowed = <File>(upload: { files: File[] } | { error: string }): File[] => {
      if ("error" in upload) throw new BrowserUploadRefusal(upload.error);
      return upload.files;
    };
    const computer = await computerOfBrowser(turn);
    return computer
      ? uploadsOnComputer(allowed(uploadsInDevice(turn, files)), join(DATA_DIR, "browser-uploads"), computer, signal)
      : uploadPaths(allowed(askedUploads(turn, files)));
  }

  async function atHome(turn: Turn, bot: BotRecord, frame: { method: "tools/list" | "tools/call"; params: BrowserFrame["params"] }, signal: AbortSignal): Promise<unknown> {
    if (frame.method === "tools/call" && turn.browserSession) {
      const waits = await browserSeats.take(turn, turn.browserSession, signal); requireActive(turn);
      if (waits) return refused(waits);
    }
    const calls = frame.method === "tools/call", owner = { threadId: turn.threadId, generation: turn.generation };
    const own = await browserIntegration(bot.id, bot.browserProfile, owner, { connect: calls });
    const nowhere = own ? null : whyNoBrowser(turn);
    if (nowhere && calls) return { ...refused(nowhere), endsScript: true };
    const browser = nowhere ? await browserIntegration(bot.id, bot.browserProfile, owner, { connect: false, listOnly: true }) : own;
    if (!browser && onVirtualComputer(turn)) throw Object.assign(new Error("The computer's browser can't be reached right now. Try again in a moment."), { status: 503 });
    if (!browser || browser.session !== turn.browserSession) throw Object.assign(new Error("this browser profile changed; start a new turn"), { status: 409 });
    let params = frame.params;
    if (frame.method === "tools/call" && params?.name === BROWSER_UPLOAD_TOOL) {
      try {
        params = { ...params, arguments: { ...params.arguments, files: await uploadsAtHome(turn, params.arguments?.files, signal) } };
      } catch (error) { requireActive(turn); if (!(error instanceof BrowserUploadRefusal)) throw error; return refused(error.message); }
    }
    const result = await browserToolCall(browser.session, browser.spec, frame.method, params, () => {
      requireActive(turn);
      const current = store.bot(bot.id);
      if (!current || !hasOwnBrowser(current) || !browserToolsEnabled(cfg) ||
          currentBrowserSession(current.id, current.browserProfile) !== browser.session) {
        throw Object.assign(new Error("Browser access changed while connecting."), { status: 409 });
      }
      const resource = computerResource(turn, current);
      if (frame.method === "tools/call" && resource) {
        const snapshot = botComputerControlSnapshot(bot.id, turn.teamComputerId);
        if (snapshot.held || !claimTurnResource(turn, resource)) throw Object.assign(new Error("This computer is held by another person or turn; wait before browsing"), { status: 409 });
      }
      if (frame.method === "tools/call" && !claimTurnResource(turn, `browser:${browser.session}`)) {
        throw Object.assign(new Error("another thread is using this browser: pause browser work until that thread finishes"), { status: 409 });
      }
    }, stepContext(bot, turn, () => liveTurn(turn.threadId))).catch((error: unknown) => {
      if (typeof (error as { status?: unknown })?.status !== "number") trailError("browser.mcp", error, { method: frame.method, call: typeof params?.name === "string" ? params.name : undefined });
      throw error;
    });
    requireActive(turn); if (frame.method === "tools/call") { browserSeats.used(turn, browser.session); if (!(result as { isError?: boolean })?.isError) noteVpsTurnActivity(turn); }
    if (frame.method === "tools/call") browserChat.used(turn.threadId);
    return result;
  }

  return async function browserCall(internalCapability: Turn, frame: BrowserFrame, signal: AbortSignal): Promise<unknown> {
    const body = await withSecrets(internalCapability, frame);
    const bot = store.bot(internalCapability.botId);
    if (!bot || !hasOwnBrowser(bot) || !browserToolsEnabled(cfg)) {
      throw Object.assign(new Error("browser tools are not enabled for this bot"), { status: 403 });
    }
    if (body?.method !== "tools/list" && body?.method !== "tools/call") throw Object.assign(new Error("unsupported browser method"), { status: 400 });
    const { name = "", arguments: args = {} } = body.params as { name?: string; arguments?: Record<string, unknown> } ?? {};
    if (name === BROWSER_GUIDE_TOOL) return browserGuide();
    const limit = body.method === "tools/call" ? whyNotAllowed(internalCapability) : null;
    if (limit) return { ...refused(limit), endsScript: true };
    const computer = body.method === "tools/call" ? device(internalCapability) : null;
    if (computer || (body.method === "tools/call" && onVirtualComputer(internalCapability))) {
      const whyNot = computer ? null : await wakeOrSayWhyNot(internalCapability, signal);
      requireActive(internalCapability);
      if (whyNot) return { ...refused(whyNot), endsScript: true };
      const control = await computerCallGate(internalCapability, signal);
      requireActive(internalCapability);
      if (control.held) return { isError: true, content: [{ type: "text", text: controlRefusal(control) }], endsScript: true };
    }
    const result = computer ? await onDevice(internalCapability, computer, name, args, signal) : await atHome(internalCapability, bot, { method: body.method, params: body.params }, signal);
    requireActive(internalCapability);
    if (name === "agent_browser_screenshot" || name === BATCH_TOOL) browserChat.screenshot(internalCapability.threadId, internalCapability.generation, result);
    const site = body.method === "tools/call" ? landingSite(name, args) : null;
    // Security: notes are read for the capability's own bot only, and never into a guest's or a chat-app group's turn.
    const notes = site && bot.memoryEnabled !== false && !cloudGuestDriven(internalCapability.threadId) && !lockedThread(internalCapability.threadId)
      ? siteNotes({ memoryIds: (id) => [id], lines: factLines }, internalCapability.botId, site) : null;
    const landed = withSiteNotes(result, notes);
    return maskHeld(body.method === "tools/call" && landed && typeof landed === "object" ? browserLoops.answer(internalCapability.threadId, name, args, landed) : landed);
  };
}
