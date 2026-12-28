import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import { resolve } from "node:path";
import { z } from "zod";

import { agentBrowserIntegration, browserEngineEncryptionKey, closeBrowserSession, inRunningBrowser, prepareBrowserSessionState } from "../../browser-engine.ts";
import { BrowserLive } from "../../browser-live.ts";
import { phaseOf, pointsAt, spotInView } from "../../browser-steps.ts";
import { relay, relayCommand, relayDevTools, relayFrame, relayInput, relayPorts, relayTarget } from "../../browser-relay.ts";
import { BROWSER_UPLOAD_TOOL } from "../../browser-relayed-tools.ts";
import { BrowserRuntime, browserRuntimeEnv, type BrowserSpawnSpec } from "../../browser-runtime.ts";
import { BrowserGone, BrowserRefusal, connectCdp, type Cdp, type CdpEvent } from "../../browser-sites.ts";
import { uploadableFiles } from "../../browser-upload.ts";
import type { DeviceBrowser, PageSpot } from "../../computers/device-control/device-control.ts";
import { inWords, type DesktopAnswer } from "../../computers/device-control/desktop-session.ts";
import { DeviceLinkError, type WebAddresses } from "../../device-link/route.ts";
import { augmentedPath } from "../../env-path.ts";
import { HARNESS_CALL_BUDGET_MS } from "../../harness-budget.ts";
import type { FillLoginDeps } from "../../login-fill.ts";
import { BATCH_TOOL, closesItsTabs } from "../tools.ts";
import { agentBrowserArguments } from "../agent-browser-args.ts";
import { agentBrowserProgram } from "../agent-browser-program.ts";
import { isControlScript } from "../page-control.ts";
import { REFUSAL_TEXT } from "../egress/policy.ts";
import type { PersonsDesktop } from "../extension-setup/extension-setup.ts";
import { botAddress, type OpenBrowser } from "./address.ts";
import { DEVICE_LOGIN_TOOL, fillUnlessStopped, loginToFill } from "./device-login.ts";
import type { TabAction, TabView } from "./device-tab-view.ts";
import { uploadsOf } from "./device-uploads.ts";
import { TAB_ADDRESSES_TOOL, tabAddresses } from "./tab-addresses.ts";

const CONNECT_MS = 5_000;
const CLOSE_MS = 5_000;
const LOOK_MS = 1_000;
const NEW_ADDRESSES_MS = 1_000;
const LIVE_PICTURE_LIMIT = { AGENT_BROWSER_STREAM_MAX_WIDTH: "1600", AGENT_BROWSER_STREAM_MAX_HEIGHT: "900" };
const SCRIPT_TOOL = "agent_browser_eval";
const LAST_LINE_OF_BOTS_SCRIPT = "//tako: a bot's script";
const OPENS_A_TAB = new Set(["agent_browser_open", "agent_browser_tab_new", BATCH_TOOL]);

const EDGE_ASKS = 'When Edge starts, it may ask the person to turn off developer mode. Tell them now to choose "Not now": "Turn off" switches off Tako\'s extension, and you can\'t work in their browser without it.';
const SETUP_CUT_OFF = "Adding Tako's extension to the person's browser was cut off, so nothing ran.";
const NO_TAB = "You have no tab open in the person's browser, so nothing ran. Tabs from earlier close some minutes after you stop using them. Open the page you need with agent_browser_open.";
const CLOSED = "Your tabs in the person's browser are closed.";
export const NOT_THERE = "The bot isn't working in this browser now.";
export const GONE = 410;
const UNREAD = "The address of the page in your browser couldn't be read, so nothing ran. Try again.";
const TURNED_OFF_IN_BROWSER = -32011;

const isAway = (error: unknown) => error instanceof BrowserGone || error instanceof BrowserRefusal && error.code === TURNED_OFF_IN_BROWSER;

class NothingRan extends Error {}
const nothingRan = (error: Error): never => { throw error instanceof NothingRan ? error : new NothingRan(`${error.message} Nothing ran.`); };

interface Tab { targetId: string; url: string; title: string; inFront?: boolean }
interface Engine { spec: BrowserSpawnSpec; tabs: Cdp }
interface Work {
  chat: string;
  session: string;
  engine: Promise<Engine>;
  began: boolean;
  news: ReturnType<typeof newsOf>;
  filling?: Promise<unknown>;
  clearPassword?: () => Promise<void>;
}

const shortHash = (text: string, length: number) => createHash("sha256").update(text).digest("hex").slice(0, length);

function asBotsScript(args: Record<string, unknown>): Record<string, unknown> {
  const asked = agentBrowserArguments(SCRIPT_TOOL, args);
  return typeof asked.script !== "string" || isControlScript(asked.script) ? asked : { ...asked, script: `${asked.script}\n${LAST_LINE_OF_BOTS_SCRIPT}` };
}

function newsOf() {
  const running = new Map<unknown, unknown>();
  const ended: string[] = [];
  return {
    hear({ method, params = {} }: CdpEvent): void {
      if (method === "Tako.notOpened") {
        const line = `${new URL(String(params.url)).host} wasn't opened (blocked: ${REFUSAL_TEXT.tako}).`;
        if (!ended.includes(line)) ended.push(line);
      }
      if (method === "Tako.tabTaken") {
        const what = params.isHeld ? "and does not give it back yet" : params.crashed ? "with a crash of the page, which was loaded again: what was typed on it before is gone" : "and Tako took it back; the cursor is in no field now, and if this step was a click, the click may not have arrived";
        const line = `Chrome took your tab away (${params.reason}) ${what}.`;
        if (!ended.includes(line)) ended.push(line);
      }
      if (method === "Browser.downloadWillBegin") running.set(params.guid, params.suggestedFilename);
      if (method !== "Browser.downloadProgress" || params.state === "inProgress") return;
      ended.push(params.filePath ? `Downloaded on this computer: ${params.filePath}. attach_file gives it to the person.` : `The download of ${running.get(params.guid)} didn't finish.`);
      running.delete(params.guid);
    },
    tell: () => [...ended.splice(0), ...[...running.values()].map((name) => `${name} is still downloading.`)],
  };
}

export function createDeviceBrowser({ dataDir, takosAddresses, personsBrowser, remember }: {
  dataDir: string;
  takosAddresses(): WebAddresses;
  remember: FillLoginDeps["remember"];
  personsBrowser: {
    connected(desktop: PersonsDesktop): Promise<OpenBrowser | null>;
    setUp(signal: AbortSignal, desktop: PersonsDesktop): Promise<OpenBrowser>;
  };
}) {
  const sessions = `open-${shortHash(resolve(dataDir), 8)}-`;
  const works = new Map<string, Work>();
  const lettingGo = new Map<string, Promise<void>>();
  const browserOf = new Map<string, OpenBrowser>();
  const notSetUp = new Map<string, string>();
  const hearAboutEdge = new Set<string>();
  /** Sessions whose tabs may still hold a password: the person's Cancel and a lost connection leave no way to clear it. */
  const unclean = new Set<string>();
  let lastFailure: Error | null = null;
  let tellStopped: (chats: string[]) => void = () => {};

  const runtime = new BrowserRuntime({
    callBudgetMs: HARNESS_CALL_BUDGET_MS - 30_000,
    relayCommand,
    closeBrowser: async (session) => {
      const engine = await works.get(session)?.engine;
      if (!engine) return false;
      await closeTabs(engine);
      return closeEngine(session, engine.spec);
    },
  });
  const live = new BrowserLive({ runtime, devTools: relayDevTools });

  const sessionOf = (chat: string) => sessions + shortHash(chat, 12);
  const closeEngine = (session: string, { command, env }: BrowserSpawnSpec) => closeBrowserSession(command, browserRuntimeEnv({ ...env, AGENT_BROWSER_SESSION: session }), CLOSE_MS);
  const tabsOf = async ({ tabs }: Engine) => (await tabs.send("Target.getTargets")).targetInfos as Tab[];

  /** Security: a page of Tako takes orders from whoever shows it, so no bot's tab gets to one. */
  const keepFromTako = ({ tabs }: Engine) => tabs.send("Tako.closeAddresses", takosAddresses());

  async function closeTabs(engine: Engine): Promise<void> {
    for (const { targetId } of await tabsOf(engine)) await engine.tabs.send("Target.closeTarget", { targetId });
  }

  /** A tab that doesn't answer is closed, so nothing a script should have cleared stays in it. */
  async function inEveryTab(session: string, engine: Engine, script: string): Promise<void> {
    try {
      for (const { targetId } of await tabsOf(engine)) {
        try {
          const { sessionId } = await engine.tabs.send("Target.attachToTarget", { targetId, flatten: true });
          const { exceptionDetails } = await engine.tabs.send("Runtime.evaluate", { expression: script }, String(sessionId));
          if (exceptionDetails) throw new Error("The script failed in the page.");
        } catch {
          await engine.tabs.send("Target.closeTarget", { targetId });
        }
      }
    } catch {
      unclean.add(session);
    }
  }

  async function start(work: Work, botName: string): Promise<Engine> {
    await lettingGo.get(work.session);
    const browser = browserOf.get(work.chat);
    if (!browser) throw new NothingRan(notSetUp.get(work.chat) ?? NO_TAB);
    const program = await agentBrowserProgram();
    if (program.kind !== "ready") throw new NothingRan(`Nothing ran: ${program.reason}`);
    const address = botAddress(browser, { id: work.chat, name: botName });
    const integration = agentBrowserIntegration({
      binaryPath: program.binaryPath, session: work.session, encryptionKey: browserEngineEncryptionKey(),
      env: { ...process.env, PATH: augmentedPath() }, attach: { cdpUrl: address },
    });
    const spec = { ...integration, env: { ...integration.env, ...LIVE_PICTURE_LIMIT } };
    await prepareBrowserSessionState(program.binaryPath, work.session, { env: spec.env, persistent: false });
    const tabs = await connectCdp(address, CONNECT_MS, {
      event: (event) => {
        if (event.method === "Tako.stopped" && works.get(work.session) === work) tellStopped([work.chat]);
        work.news.hear(event);
      },
      closed: () => void letGo(work),
    });
    const engine = { spec, tabs };
    try {
      await tabs.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
      if (unclean.has(work.session)) await closeTabs(engine);
      unclean.delete(work.session);
    } catch (error) {
      tabs.close();
      throw error;
    }
    return engine;
  }

  function workOf(chat: string, botName: string): Work {
    const session = sessionOf(chat);
    const known = works.get(session);
    if (known) return known;
    const work = { chat, session, began: false, news: newsOf() } as Work;
    work.engine = start(work, botName);
    works.set(session, work);
    work.engine.catch(() => { if (works.get(session) === work) works.delete(session); });
    return work;
  }

  async function end(work: Work, stopped: boolean): Promise<void> {
    const { session } = work;
    const started = await work.engine.catch(() => null);
    if (!started) return;
    await work.filling;
    await work.clearPassword?.();
    if (stopped) await started.tabs.send("Tako.stop").catch(() => undefined);
    await started.tabs.send("Browser.close").catch(() => undefined);
    await closeEngine(session, started.spec);
    await runtime.close(session);
  }

  async function letGo(work: Work | undefined, stopped = false): Promise<void> {
    if (!work || works.get(work.session) !== work) return;
    const { session } = work;
    works.delete(session);
    browserOf.delete(work.chat);
    live.closeForSession(session);
    const gone = end(work, stopped);
    lettingGo.set(session, gone);
    await gone;
    if (lettingGo.get(session) === gone) lettingGo.delete(session);
  }

  async function closeChat(chat: string): Promise<boolean> {
    const work = works.get(sessionOf(chat));
    if (!work) return false;
    await closeTabs(await work.engine);
    await letGo(work);
    return true;
  }

  async function fillLogin(work: Work, engine: Engine, args: Record<string, unknown>, signal: AbortSignal): Promise<DesktopAnswer> {
    const { spec } = engine, { env } = relayTarget(spec, work.session);
    const input = { engine: (command: string[]) => inRunningBrowser(spec.command, env, command), ...relayInput(spec, work.session), remember, inEveryTab: (script: string) => inEveryTab(work.session, engine, script) };
    const filling = runtime.withSecretInput(work.session, spec, async () => {
      await work.clearPassword?.();
      const outcome = await fillUnlessStopped(loginToFill.parse(args), input, signal);
      work.clearPassword = outcome.held?.clear;
      return outcome;
    });
    work.filling = filling.catch(() => undefined).finally(() => { work.filling = undefined; });
    const { held: _held, ...outcome } = await filling;
    return { content: [{ type: "text", text: outcome.text }], isError: !outcome.ok, structuredContent: outcome };
  }

  /** Asked without attaching to the tabs: Chrome's debugging bar would move the pages in every window of the person. */
  async function addressesOf(chat: string, botName: string): Promise<string[]> {
    const browser = browserOf.get(chat);
    if (!browser) return [];
    try {
      const relay = await connectCdp(botAddress(browser, { id: chat, name: botName }), CONNECT_MS);
      const { targetInfos } = await relay.send("Target.getTargets").finally(relay.close);
      return z.array(tabAddresses).parse(targetInfos).flatMap(({ addresses }) => addresses);
    } catch (error) {
      if (isAway(error)) return [];
      throw new NothingRan(UNREAD);
    }
  }

  async function spotOn(session: string, engine: Engine, tool: string, args: Record<string, unknown>): Promise<PageSpot | null> {
    const port = pointsAt(tool) ? await relayPorts.attachedPort(relayTarget(engine.spec, session)) : null;
    const spot = port && await spotInView((command) => relay(port, command, { timeoutMs: LOOK_MS }).catch(() => null), args);
    if (!spot) return null;
    const { x, y, page: { url, title, vw: width, vh: height } } = spot;
    const isInFront = title && (await tabsOf(engine)).some((tab) => tab.inFront && tab.url === url && tab.title === title);
    return { x: Math.round(x), y: Math.round(y), phase: phaseOf(tool), pageInFront: isInFront ? { title, width, height } : null };
  }

  async function run(chat: string, botName: string, tool: string, args: Record<string, unknown>, signal: AbortSignal, pointed: (spot: PageSpot) => Promise<void>): Promise<DesktopAnswer> {
    if (tool === TAB_ADDRESSES_TOOL) {
      return { content: [], isError: false, structuredContent: { addresses: await addressesOf(chat, botName) } satisfies z.infer<typeof tabAddresses> };
    }
    if (tool === BROWSER_UPLOAD_TOOL) {
      const files = uploadableFiles(args.files, [uploadsOf(dataDir, chat)]);
      if ("error" in files) return inWords(files.error);
    }
    const work = workOf(chat, botName);
    const engine = await work.engine.catch(nothingRan);
    if (!work.began && !OPENS_A_TAB.has(tool) && !(await tabsOf(engine)).length) throw new NothingRan(NO_TAB);
    if (closesItsTabs(tool)) {
      await closeChat(chat);
      return { content: [{ type: "text", text: CLOSED }], isError: false };
    }
    work.began = true;
    await keepFromTako(engine).catch(nothingRan);
    const keeping = setInterval(() => { keepFromTako(engine).catch(() => {}); }, NEW_ADDRESSES_MS);
    const letUp = () => clearInterval(keeping);
    if (tool === DEVICE_LOGIN_TOOL) return fillLogin(work, engine, args, signal).finally(letUp);
    const spot = await spotOn(work.session, engine, tool, args).catch(() => null);
    const showing = spot && pointed(spot).catch(() => {});
    const answer = await runtime.agentRpc(work.session, engine.spec, "tools/call", { name: tool, arguments: tool === SCRIPT_TOOL ? asBotsScript(args) : args }, () => signal.throwIfAborted()).finally(letUp);
    await showing;
    const { content, isError } = answer as { content: DesktopAnswer["content"]; isError?: boolean };
    const spotAfterScroll = spot || isError ? null : await spotOn(work.session, engine, tool, args).catch(() => null);
    if (spotAfterScroll) await pointed(spotAfterScroll).catch(() => {});
    const news = [...(hearAboutEdge.delete(chat) ? [EDGE_ASKS] : []), ...work.news.tell()];
    return { content: [...content, ...news.map((text) => ({ type: "text" as const, text }))], isError: isError === true };
  }

  const deviceBrowser: DeviceBrowser = {
    async setupFor(chat, tool, desktop) {
      const isThere = async () => {
        const browser = await personsBrowser.connected(desktop);
        if (browser) browserOf.set(chat, browser);
        return browser !== null;
      };
      if (works.has(sessionOf(chat)) || notSetUp.has(chat) || await isThere() || !OPENS_A_TAB.has(tool)) return null;
      const failedBefore = lastFailure;
      return async (signal) => {
        if (await isThere()) return;
        if (lastFailure === failedBefore) {
          notSetUp.set(chat, SETUP_CUT_OFF);
          try {
            const browser = await personsBrowser.setUp(signal, desktop);
            browserOf.set(chat, browser);
            notSetUp.delete(chat);
            if (browser.browser === "edge") hearAboutEdge.add(chat);
            return;
          } catch (error) {
            signal.throwIfAborted();
            lastFailure = error as Error;
          }
        }
        notSetUp.set(chat, lastFailure!.message);
      };
    },
    async call({ bot, chat }, tool, args, signal, pointed) {
      const stopped = new Promise<never>((_resolve, reject) => { signal.addEventListener("abort", () => reject(signal.reason), { once: true }); });
      try {
        return await Promise.race([run(chat, bot.name, tool, args, signal, pointed), stopped]);
      } catch (error) {
        if (error instanceof NothingRan) return inWords(error.message);
        throw error;
      }
    },
    async picture(chat) {
      const work = works.get(sessionOf(chat));
      if (!work) throw new Error(NOT_THERE);
      const { spec } = await work.engine;
      return (await runtime.previewFrame(work.session, () => relayFrame(spec, work.session))).png;
    },
    async done(chat, { stopped }) {
      notSetUp.delete(chat);
      browserOf.delete(chat);
      await letGo(works.get(sessionOf(chat)), stopped);
    },
    onStopped(listener) { tellStopped = listener; },
    async showsSecret() {
      const shown = await Promise.all([...works.keys()].map((session) => runtime.hidesPage(session)));
      return shown.includes(true);
    },
  };

  return {
    ...deviceBrowser,
    owns: (session: string) => session.startsWith(sessions),
    inUse: (session: string) => works.has(session) || lettingGo.has(session),
    async watch(chat: string, view: Omit<TabView, "chat">, res: ServerResponse): Promise<void> {
      const session = sessionOf(chat);
      const work = works.get(session);
      const spec = work && (await work.engine).spec;
      if (!spec || await relayPorts.attachedPort(relayTarget(spec, session)) === null) throw new DeviceLinkError(GONE, NOT_THERE);
      await live.open({ ...view, botId: chat, session, spec, res, isCurrent: () => works.get(session) === work });
    },
    act: (chat: string, action: Omit<TabAction, "chat">) => live.action({ ...action, botId: chat }),
    letGoOfAll: async () => { await Promise.all([...works.values()].map((work) => letGo(work))); },
    close: closeChat,
  };
}
