import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

import { COMPUTER_MAY, COMPUTER_STOPS, type ComputerMay, type ComputerStop, type ComputerUseView } from "../../../../packages/shared/computer-use.ts";
import type { PersonsDesktop } from "../../browser/extension-setup/extension-setup.ts";
import { deviceUploads } from "../../browser/open-browser/device-uploads.ts";
import { TAB_ADDRESSES_TOOL } from "../../browser/open-browser/tab-addresses.ts";
import { scrubBrowserResult } from "../../browser-tool-shape.ts";
import { isBrowserTool } from "../../browser/tools.ts";
import { whyNotOnline, type DeviceLink } from "../../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../../device-link/route.ts";
import { sealedCall, sealedCalls } from "../../device-link/sealed-calls.ts";
import { HARNESS_CALL_BUDGET_MS } from "../../harness-budget.ts";
import { scrubHeldSecrets } from "../../redact.ts";
import { whyStopped, type ComputerEntry, type ComputerYes, type ScreenCall, type DeviceAnswer, type DeviceCall, type DeviceControl } from "../device-computers.ts";
import { spotsOf } from "./bot-spot.ts";
import type { BotSpot, ComputerApp, InputTarget, Page } from "./computer-app.ts";
import { deviceFiles } from "./device-files.ts";
import { inWords, openDesktopSession, type DesktopAnswer, type DesktopProgram, type DesktopSession } from "./desktop-session.ts";
import { DESKTOP_TOOLS, programCall, programTool, type ProgramCall } from "./desktop-tools.ts";
import { keptSessions } from "./kept-sessions.ts";
import { computerPermissions, type BotTurn } from "./permissions.ts";
import { snapshotKeepingPlaces } from "./snapshot-places.ts";
import { screenshotInWindowXy } from "./window-photo.ts";

const CALL_LIMIT_MS = HARNESS_CALL_BUDGET_MS - 20_000;
const CANCEL_LIMIT_MS = 5_000;
const PICTURE_LIMIT_MS = 15_000;
const PLACE_LIMIT_MS = 500;
const IDLE_MS = 5 * 60_000;
const LOOK_FIRST = "Part of it may have happened: check before you repeat it.";
const TYPING = "The person is typing on this computer, so nothing ran. Try again in a moment.";
const TAKES_THE_WINDOW_IN_FRONT = ["press", "minimize", "maximize", "restore", "resize-window", "move-window"].map(programTool);
const SHOWS_A_SECRET = "A filled password or one-time code stands on a page in this computer's browser, so no picture of the screen is taken now. Send the form there first, or try again in a minute: what was not sent is cleared by then.";
const NAME_A_WINDOW = `On this computer that command needs window_id or app: without one it goes to the window the person has in front. Nothing happened. desktop_observe {command: "list-windows"} lists the windows.`;
const SENT_TO_A_WINDOW = ["press", "mouse-click"].map(programTool);
const PRIMARY_SCREEN = 0;
const WINDOW_ID = /^w-\d{1,18}$/;
const NAME_THE_WINDOW = `In the background that command needs the window_id that desktop_observe {command: "list-windows"} gives, not only app. Nothing happened.`;
const OWN_WINDOW = "That went to one of Tako's own windows, where only the person presses and types. It had no effect there. Ask them to do this step.";
const UNDONE_WHEN_POINTER_AND_FRONT_GO_BACK = ["hover", "mouse-move", "focus-window", "right-click"].map(programTool);

const wireId = z.string().min(1).max(200);
const deviceTurn = z.strictObject({ chat: wireId, turn: wireId });
const endedTurn = deviceTurn.extend({ stopped: z.boolean() });
const pictureOfTurn = deviceTurn.extend({ bot: z.strictObject({ id: wireId, name: z.string().min(1).max(200), color: z.string().regex(/^#[0-9a-f]{6}$/i) }) });
const deviceCall = pictureOfTurn.extend({
  id: wireId,
  tool: wireId,
  arguments: z.record(z.string(), z.unknown()),
});
const stopped = z.strictObject({ stopped: z.enum(COMPUTER_STOPS) });
const refusal = z.strictObject({ refused: z.union([z.enum(["ask", "never", "locked", "no-app", "unsupported", "older-version"]), stopped]) });
const answer: z.ZodType<DesktopAnswer & Pick<DeviceAnswer, "cut">> = z.object({
  content: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("image"), data: z.string(), mimeType: z.string() }),
  ])),
  isError: z.boolean(),
  structuredContent: z.unknown().optional(),
  cut: stopped.optional(),
});
type Answer = z.infer<typeof answer>;
const devicePointer = z.strictObject({
  x: z.number(), y: z.number(), phase: z.enum(["move", "click", "drag"]), surface: z.literal("browser").optional(), display: z.string().max(100).optional(),
});
export type DevicePointer = z.infer<typeof devicePointer>;
const useView: z.ZodType<ComputerUseView> = z.object({
  unavailable: z.enum(["no-app", "locked", "unsupported"]).nullable(),
  may: z.enum(COMPUTER_MAY),
});
const botTurn = z.strictObject({ bot: wireId, chat: wireId, turn: wireId });

/** Security: sealed, since what a bot types can be a value from the Vault. */
const callRoute = linkRoute("device-control-call", sealedCall, z.union([refusal, answer]));
const pictureRoute = linkRoute("device-control-picture", pictureOfTurn, z.object({ jpeg: z.string().nullable() }));
const pointedRoute = linkRoute("device-control-pointed", devicePointer.extend({ chat: wireId }), z.object({}));
const cancelRoute = linkRoute("device-control-cancel", z.strictObject({ id: wireId }), z.object({ running: z.boolean() }));
const endTurnRoute = linkRoute("device-control-end-turn", endedTurn, z.object({}));
const viewRoute = linkRoute("device-control-view", z.strictObject({}), useView);
const screenCall = z.strictObject({ tool: z.string(), arguments: z.record(z.string(), z.unknown()) });
const entryRoute = linkRoute("device-control-entry", botTurn.extend({ screenCall: screenCall.optional() }), z.object({ refused: z.enum(["ask", "never"]).nullable() }));
/** Security: `allowRoute` and `changeRoute` write what bots may do here. Only another device of the person reaches them, and
 * its server calls them only for a person's own answer, or in Full access. */
const allowRoute = linkRoute("device-control-allow", z.strictObject({ bot: wireId, chat: wireId, answer: z.union([z.enum(["always", "chat"]), z.strictObject({ onlyTurn: wireId })]) }), z.object({}));
const choiceChangedRoute = linkRoute("device-control-choice-changed", z.strictObject({ may: z.enum(COMPUTER_MAY) }), z.object({}));
const changeRoute = linkRoute("device-control-change", z.strictObject({ may: z.enum(COMPUTER_MAY) }), useView);

type DeviceTurn = z.infer<typeof deviceTurn>;

export interface PageSpot extends Pick<BotSpot, "x" | "y" | "phase"> { pageInFront: Page | null }

export interface DeviceBrowser {
  setupFor(chat: string, tool: string, desktop: PersonsDesktop): Promise<((signal: AbortSignal) => Promise<void>) | null>;
  call(turn: Pick<DeviceCall, "bot" | "chat" | "turn">, tool: string, args: Record<string, unknown>, signal: AbortSignal, pointed: (spot: PageSpot) => Promise<void>): Promise<DesktopAnswer>;
  picture(chat: string): Promise<string>;
  done(chat: string, how: { stopped: boolean }): Promise<void>;
  showsSecret(): Promise<boolean>;
  onStopped(listener: (chats: string[]) => void): void;
}
type DeviceRefusal = z.infer<typeof refusal>;

class StoppedHere {
  readonly why: ComputerStop;
  constructor(why: ComputerStop) { this.why = why; }
}

interface Use {
  chat: string;
  turn: string;
  bot: string;
  idle: NodeJS.Timeout;
  desktop?: DesktopSession;
  shows?: Shown;
}

type Shown = { in: "browser" } | { in: "window"; window: { window_id: string } | { app: string }; unchangedPicture?: string };

type CallHere = DeviceCall & { id: string; from: string; key: string; stop: AbortSignal; limit: AbortSignal };

interface Running extends DeviceTurn {
  from: string;
  stop: AbortController;
  answered: Promise<unknown>;
}

const imageIn = ({ content }: DesktopAnswer) => content.find((part) => part.type === "image")?.data;

const snapshotOfWindow = z.object({ data: z.object({ window: z.object({ id: z.string() }) }) });
function windowRead({ content }: DesktopAnswer): { window_id: string } | undefined {
  const text = content.find((part) => part.type === "text")?.text;
  try {
    const read = snapshotOfWindow.safeParse(JSON.parse(text ?? ""));
    return read.data && { window_id: read.data.data.window.id };
  } catch { return undefined; }
}

const isOfAnAdministrator = ({ content, isError }: DesktopAnswer) => isError && content.some((part) => part.type === "text" && part.text.includes("higher integrity level"));

function shownAfter(before: Shown | undefined, { name, arguments: { window_id, app, screen } }: ProgramCall, answer: DesktopAnswer): Shown | undefined {
  const window = typeof window_id === "string" ? { window_id } : windowRead(answer) ?? (typeof app === "string" ? { app } : before?.in === "window" ? before.window : undefined);
  if (!window || screen !== undefined) return before;
  return { in: "window", window, unchangedPicture: name === programTool("screenshot") ? imageIn(answer) : undefined };
}

const showsOneWindow = ({ name, arguments: { window_id, app } }: ProgramCall) => name === programTool("screenshot") && Boolean(window_id ?? app);

const inTheLog = (error: unknown) => { console.warn(`[device-control] ${error instanceof Error ? error.message : String(error)}`); };

export function startDeviceControl({ link, app, browser, dataDir, ...deps }: {
  link: Pick<DeviceLink, "id" | "devices" | "call" | "handle" | "rawRequest" | "handleRawRequest">;
  app: ComputerApp;
  agentDesktop: Pick<DesktopProgram, "command" | "args" | "env"> | null;
  browser: DeviceBrowser | null;
  dataDir: string;
  pointed(deviceId: string, chat: string, pointer: DevicePointer): void;
  setToNever(): void;
  choiceChanged(deviceId: string, may: ComputerMay): void;
}): DeviceControl & { saveFile: ReturnType<typeof deviceFiles>; uploadToBrowser: ReturnType<typeof deviceUploads> } {
  const permissions = computerPermissions(dataDir);
  const kept = keptSessions(`tako-${link.id}`);
  const program = deps.agentDesktop && { ...deps.agentDesktop, realMouse: "asked" as const, sessionName: kept.name, forget: kept.forget };
  if (program) kept.forgetAll();
  const uses = new Map<string, Use>();
  const running = new Map<string, Running>();

  const unavailable = async () => await app.unavailable() ?? (program ? null : "unsupported" as const);
  const viewHere = async () => ({ unavailable: await unavailable(), may: permissions.may() });
  const entryHere = async ({ screenCall, ...turn }: BotTurn & { screenCall?: ScreenCall }): Promise<ComputerEntry> => {
    const refused = permissions.refusal(turn);
    if (typeof refused !== "string") return refused && !screenCall ? "ask" : null;
    const endsBeforeTheQuestion = refused === "ask" && screenCall && (await unavailable() !== null || !("name" in sortedCall(screenCall)));
    return endsBeforeTheQuestion ? null : refused;
  };

  function sortedCall({ tool: named, arguments: args }: ScreenCall): ProgramCall | { refused: "older-version" } | { words: string } {
    const tool = DESKTOP_TOOLS.find((one) => one === named);
    if (!tool) return { refused: "older-version" };
    const asked = programCall(tool, args);
    if ("refused" in asked) return { words: asked.refused };
    if (TAKES_THE_WINDOW_IN_FRONT.includes(asked.name) && !asked.arguments.window_id && !asked.arguments.app) return { words: NAME_A_WINDOW };
    const hasToNameIt = SENT_TO_A_WINDOW.includes(asked.name) && !(asked.headed && asked.arguments.window_id === undefined);
    return hasToNameIt && !WINDOW_ID.test(String(asked.arguments.window_id)) ? { words: NAME_THE_WINDOW } : asked;
  }

  function closeDesktop(use: Use): void {
    void use.desktop?.close();
    use.desktop = undefined;
  }

  function letGo(key: string, use: Use, how: { stopped: boolean }): void {
    uses.delete(key);
    clearTimeout(use.idle);
    closeDesktop(use);
    browser?.done(use.chat, how).catch(inTheLog);
  }

  function endUse(key: string, how = { stopped: false }): void {
    const use = uses.get(key)!;
    letGo(key, use, how);
    app.done(use.chat).catch(inTheLog);
  }

  function useFor(key: string, { chat, turn, bot }: DeviceCall): Use {
    const use = uses.get(key) ?? { chat, turn, bot: bot.id, idle: setTimeout(() => endUse(key), IDLE_MS).unref() };
    uses.set(key, use);
    use.turn = turn;
    use.idle.refresh();
    return use;
  }

  async function stopChats(chats: string[], why: ComputerStop): Promise<void> {
    const calls = [...running.values()].filter((call) => chats.includes(call.chat));
    for (const call of calls) call.stop.abort(new StoppedHere(why));
    for (const [key, use] of uses) {
      if (!chats.includes(use.chat)) continue;
      permissions.stop(use, why);
      letGo(key, use, { stopped: true });
    }
    await Promise.all(calls.map((call) => call.answered));
  }

  app.onStopped((chats, why) => {
    for (const use of uses.values()) closeDesktop(use);
    void stopChats(chats, why);
  });
  browser?.onStopped(async (chats) => {
    await stopChats(chats, "pressed");
    for (const chat of chats) app.done(chat).catch(inTheLog);
  });

  /** Security: every call on this device goes through here, so nothing runs that the person didn't allow, can't see or can't stop. */
  async function guarded<Result>(
    { id, key, stop, limit, ...call }: CallHere,
    how: { real: boolean; stays: boolean; targets?: (use: Use) => Promise<InputTarget[]> },
    run: (use: Use, signal: AbortSignal) => Promise<Result>,
  ): Promise<Result | Answer | DeviceRefusal> {
    const signal = AbortSignal.any([stop, limit]);
    const { chat, turn, bot } = call;
    let began = false;
    try {
      const refused = permissions.refusal({ bot: bot.id, chat, turn });
      if (refused) return { refused: refused === "ask" ? await unavailable() ?? refused : refused };
      const use = useFor(key, call);
      const said = await app.begin({ call: id, chat, turn, bot, real: how.real, targets: await how.targets?.(use) ?? [] });
      if (said === "busy") return inWords(TYPING);
      if (said === "own-window") return inWords(OWN_WINDOW);
      if (said !== "go") return { refused: said };
      began = true;
      let result: Result;
      let ended: Awaited<ReturnType<ComputerApp["end"]>> | void;
      try {
        signal.throwIfAborted();
        result = await run(use, signal);
      } finally { ended = await app.end(id, how.stays).catch(inTheLog); }
      return ended === "own-window" ? inWords(OWN_WINDOW) : result;
    } catch (error) {
      if (stop.reason instanceof StoppedHere) {
        const { why } = stop.reason;
        return { ...inWords(`${whyStopped(why, "this computer")} during this call. Part of it may have happened. Nothing more runs there in this turn.`), cut: { stopped: why } };
      }
      const reason = stop.aborted ? "Stopped." : signal.aborted ? `Stopped after ${CALL_LIMIT_MS / 1_000} seconds.` : error instanceof Error ? error.message : String(error);
      return inWords(`${reason} ${began ? LOOK_FIRST : "Nothing happened."}`);
    }
  }

  /** Security: a bot that presses in the app's own windows could answer the questions that are for the person. */
  async function inputTargets({ name, arguments: { window_id, ref_id, from, to } }: ProgramCall, { desktop }: Use): Promise<InputTarget[]> {
    const session = await desktop?.id;
    const processes = [ref_id, from, to].map((ref) => (session && typeof ref === "string" ? kept.elementOf(session, ref)?.pid ?? null : null));
    return [
      ...(window_id !== undefined && SENT_TO_A_WINDOW.includes(name) ? [window_id as InputTarget] : []),
      ...processes.flatMap((process) => (process === null ? [] : [`p-${process}` as const])),
    ];
  }

  function tellHome({ from, chat }: CallHere, pointer: DevicePointer): void {
    if (from === link.id) return deps.pointed(from, chat, pointer);
    link.call(from, pointedRoute, { chat, ...pointer }).catch(inTheLog);
  }

  async function show(call: CallHere, spot: BotSpot): Promise<void> {
    const seen = await app.point(call.id, spot);
    if (seen) tellHome(call, { ...seen, phase: spot.phase });
  }

  async function showWhileItRuns(call: CallHere, asked: ProgramCall, desktop: DesktopSession, answering: Promise<DesktopAnswer>, signal: AbortSignal): Promise<void> {
    const spots = spotsOf(asked, answering, {
      boundsOf: (ref) => desktop.call({ name: programTool("get"), arguments: { ref_id: ref, property: "bounds", timeout_ms: PLACE_LIMIT_MS }, headed: false }, signal),
      keptOf: async (ref) => kept.elementOf(await desktop.id, ref),
    });
    for await (const spot of spots) await show(call, spot);
  }

  async function onDesktop(call: CallHere, forTheBot = true): Promise<Answer | DeviceRefusal> {
    const { tool } = call;
    const asked = sortedCall(call);
    if ("refused" in asked) return asked;
    if (!program) return { refused: await unavailable() ?? "unsupported" };
    if ("words" in asked) return inWords(asked.words);
    const { window_id } = asked.arguments;
    return guarded(call, {
      real: asked.headed,
      stays: UNDONE_WHEN_POINTER_AND_FRONT_GO_BACK.includes(asked.name),
      targets: async (use) => (tool === "desktop_act" ? inputTargets(asked, use) : []),
    }, async (use, signal) => {
      if (asked.name === programTool("screenshot") && await browser?.showsSecret()) return inWords(SHOWS_A_SECRET);
      const desktop = use.desktop ??= openDesktopSession(program);
      try {
        const answering = snapshotKeepingPlaces(asked, (one) => desktop.call(one, signal));
        const showing = showWhileItRuns(call, asked, desktop, answering, signal).catch(() => {});
        const answer = await answering;
        await showing;
        if (!answer.isError) use.shows = shownAfter(use.shows, asked, answer);
        if (forTheBot && !answer.isError && showsOneWindow(asked)) {
          const listed = await desktop.call({ name: programTool("list-windows"), arguments: window_id === undefined ? { app: asked.arguments.app } : {}, headed: false }, signal);
          return await screenshotInWindowXy(answer, listed, window_id);
        }
        return isOfAnAdministrator(answer) ? inWords("That window belongs to a program with administrator rights, which Windows lets no other program read or control. Nothing happened. Ask the person to do this step.") : answer;
      } catch (error) {
        if (!signal.aborted && use.desktop === desktop) closeDesktop(use);
        throw error;
      }
    });
  }

  async function inBrowser(call: CallHere): Promise<Answer | DeviceRefusal> {
    if (!browser || !program) return { refused: await unavailable() ?? "unsupported" };
    const setUp = await browser.setupFor(call.chat, call.tool, { open: () => openDesktopSession(program), defaultBrowser: app.defaultBrowser });
    const refused = setUp && await guarded({ ...call, id: `${call.id}:setup` }, { real: true, stays: false }, (_use, signal) => setUp(signal));
    if (refused) return refused;
    return guarded(call, { real: false, stays: false }, (use, signal) => {
      if (call.tool !== TAB_ADDRESSES_TOOL) use.shows = { in: "browser" };
      return browser.call(call, call.tool, call.arguments, signal, async ({ pageInFront: page, ...spot }) => {
        tellHome(call, { ...spot, surface: "browser" });
        if (page) await show(call, { ...spot, page });
      });
    });
  }

  function runHere(call: z.infer<typeof deviceCall>, from: string, run = isBrowserTool(call.tool) ? inBrowser : onDesktop): Promise<Answer | DeviceRefusal> {
    const id = `${from}:${call.id}`;
    const stop = new AbortController();
    const answering = run({ ...call, id, from, key: `${from}:${call.chat}`, stop: stop.signal, limit: AbortSignal.timeout(CALL_LIMIT_MS) });
    const answered = answering.then((said) => scrubBrowserResult(said, scrubHeldSecrets) as Answer | DeviceRefusal);
    running.set(id, { from, chat: call.chat, turn: call.turn, stop, answered });
    return answered.finally(() => running.delete(id));
  }

  const looking = (look: () => Promise<string>) => (call: CallHere) => guarded(call, { real: false, stays: false }, async (): Promise<Answer> =>
    ({ content: [{ type: "image", data: await look(), mimeType: "image/jpeg" }], isError: false }));

  async function pictureHere(turn: z.infer<typeof pictureOfTurn>, from: string): Promise<string | null> {
    const use = uses.get(`${from}:${turn.chat}`);
    if (use?.turn !== turn.turn) return null;
    const { shows } = use;
    const call = { ...turn, id: randomUUID() };
    const seen = (look: () => Promise<string>) => runHere({ ...call, tool: "agent_browser_screenshot", arguments: {} }, from, looking(look));
    const answer = await (shows?.in === "browser" ? seen(() => browser!.picture(turn.chat))
      : shows?.unchangedPicture ? seen(async () => shows.unchangedPicture!)
      : runHere({ ...call, tool: "desktop_observe", arguments: { command: "screenshot", ...shows?.window ?? { screen: PRIMARY_SCREEN } } }, from, (still) => onDesktop(still, false)));
    const picture = "refused" in answer || answer.isError ? undefined : imageIn(answer);
    if (use.shows?.in === "window" && use.shows.unchangedPicture === picture) use.shows = { in: "window", window: use.shows.window };
    return picture ? app.smallPicture(picture) : null;
  }

  function cancelHere(id: string, from: string): { running: boolean } {
    const call = running.get(`${from}:${id}`);
    call?.stop.abort();
    return { running: call !== undefined };
  }

  async function endTurnHere({ chat, turn, stopped: wasStopped }: z.infer<typeof endedTurn>, from: string): Promise<void> {
    const calls = [...running.values()].filter((call) => call.from === from && call.chat === chat && call.turn === turn);
    for (const call of calls) call.stop.abort();
    await Promise.all(calls.map((call) => call.answered));
    if (uses.get(`${from}:${chat}`)?.turn === turn) endUse(`${from}:${chat}`, { stopped: wasStopped });
  }

  const { sealedFor, open } = sealedCalls(link, "device-control-key");
  link.handle(callRoute, async (sealed, caller) => runHere(deviceCall.parse(open(sealed)), caller.id));
  link.handle(pictureRoute, async (turn, caller) => ({ jpeg: await pictureHere(turn, caller.id) }));
  link.handle(pointedRoute, async ({ chat, ...pointer }, caller) => {
    deps.pointed(caller.id, chat, pointer);
    return {};
  });
  link.handle(cancelRoute, async ({ id }, caller) => cancelHere(id, caller.id));
  link.handle(endTurnRoute, async (turn, caller) => {
    await endTurnHere(turn, caller.id);
    return {};
  });
  link.handle(viewRoute, viewHere);
  const tellEveryDevice = (): void => {
    const may = permissions.may();
    deps.choiceChanged(link.id, may);
    for (const device of link.devices()) if (device.id !== link.id && device.online) link.call(device.id, choiceChangedRoute, { may }).catch(inTheLog);
  };
  const allowHere = (bot: string, chat: string, said: Exclude<ComputerYes, "deny">): void => {
    permissions.allow(bot, chat, said);
    if (said === "always") tellEveryDevice();
  };
  link.handle(allowRoute, async ({ bot, chat, answer: said }) => {
    allowHere(bot, chat, said);
    return {};
  });
  link.handle(choiceChangedRoute, async ({ may }, caller) => {
    deps.choiceChanged(caller.id, may);
    return {};
  });
  link.handle(entryRoute, async (turn) => ({ refused: await entryHere(turn) }));
  const changeHere = (may: ComputerMay) => {
    permissions.change(may);
    if (may === "never") deps.setToNever();
    tellEveryDevice();
    return viewHere();
  };
  link.handle(changeRoute, async ({ may }) => changeHere(may));

  const deviceAt = (deviceId: string) => link.devices().find((device) => device.id === deviceId);

  function neverReached(deviceId: string, { status }: DeviceLinkError): "offline" | "older-version" | null {
    if (status === 404 && deviceAt(deviceId)) return "older-version";
    return status === 503 ? "offline" : null;
  }

  async function goneOffline(deviceId: string, settled: AbortSignal): Promise<never> {
    const wasOnline = deviceAt(deviceId)?.online;
    for (;;) {
      await sleep(500, undefined, { signal: settled });
      const device = deviceAt(deviceId);
      if (wasOnline && !device?.online) throw new DeviceLinkError(504, device ? whyNotOnline(device) : "That computer is no longer one of your devices.");
    }
  }

  return {
    async call(deviceId, call, signal) {
      if (signal.aborted) return inWords("Stopped before it began. Nothing happened.");
      const asked = { id: randomUUID(), ...call };
      const here = deviceId === link.id;
      const settled = new AbortController();
      const cancel = async () => {
        while (!settled.signal.aborted) {
          const { running: found } = here ? cancelHere(asked.id, link.id)
            : await link.call(deviceId, cancelRoute, { id: asked.id }, { timeoutMs: CANCEL_LIMIT_MS }).catch(() => ({ running: false }));
          if (found) return;
          await sleep(200);
        }
      };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        if (here) return await runHere(asked, link.id);
        return await Promise.race([sealedFor(deviceId, asked, (sealed) => link.call(deviceId, callRoute, sealed, { timeoutMs: HARNESS_CALL_BUDGET_MS })), goneOffline(deviceId, settled.signal)]);
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        const refused = neverReached(deviceId, error) ?? (error.status === 404 ? "offline" : null);
        if (refused) return { refused };
        return { ...inWords(`${error.message} ${error.status < 500 ? "Nothing happened there." : LOOK_FIRST}`), ...(error.status === 504 ? { cut: "lost" as const } : {}) };
      } finally {
        settled.abort();
        signal.removeEventListener("abort", cancel);
      }
    },
    async allow(deviceId, bot, chat, said) {
      if (deviceId === link.id) return allowHere(bot, chat, said);
      await link.call(deviceId, allowRoute, { bot, chat, answer: said });
    },
    async picture(deviceId, turn) {
      try {
        return deviceId === link.id ? await pictureHere(turn, link.id) : (await link.call(deviceId, pictureRoute, turn, { timeoutMs: PICTURE_LIMIT_MS })).jpeg;
      } catch (error) {
        inTheLog(error);
        return null;
      }
    },
    async view(deviceId) {
      if (deviceId === link.id) return viewHere();
      try {
        return await link.call(deviceId, viewRoute, {});
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        const why = neverReached(deviceId, error) ?? (error.status === 504 ? "offline" : null);
        if (!why) throw error;
        return { unavailable: why, may: null };
      }
    },
    async change(deviceId, may) {
      return deviceId === link.id ? changeHere(may) : link.call(deviceId, changeRoute, { may });
    },
    async entry(deviceId, turn) {
      return deviceId === link.id ? entryHere(turn) : (await link.call(deviceId, entryRoute, turn)).refused;
    },
    neverHere: () => permissions.may() === "never",
    saveFile: deviceFiles({ link, dataDir, refused: (turn) => permissions.refusal(turn) !== null }),
    uploadToBrowser: deviceUploads({ link, dataDir, refused: (turn) => permissions.refusal(turn) !== null }),
    turnOver(deviceId, turn) {
      const over = deviceId === link.id ? endTurnHere(turn, link.id) : link.call(deviceId, endTurnRoute, turn);
      over.catch(inTheLog);
    },
  };
}
