import { randomUUID } from "node:crypto";
import { onTestFinished } from "vite-plus/test";
import type { Page } from "playwright-core";
import type { OptionCardData, WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { Call } from "./call.ts";
import type { Clock } from "./clock.ts";
import { GitFolder } from "./git-folder.ts";
import { LiveConnection } from "./live-connection.ts";
import type { PretendApp } from "./pretend-app.ts";
import { PretendPage } from "./pretend-page.ts";
import type { PretendService } from "./pretend-service.ts";
import type { Answers, PretendAi } from "./pretend-ai.ts";
import type { PretendDiscord } from "./pretend-discord.ts";
import type { PretendPhone } from "./pretend-phones.ts";
import type { Group, PretendTelegram, Somebody } from "./pretend-telegram.ts";
import { WebAddress } from "./web-address.ts";
import { sealsForCard, sealsValues, type SealKey } from "./seals.ts";

const NEWEST_WELCOME = 1_000, LOOKS_AGAIN_AFTER_MS = 50, A_SECOND_MS = 1_000, A_MINUTE_MS = 60_000, WHOLE_CHAT = 500;

interface Waiting { queueId: string; text: string }
export interface Every { day: string; timeZone: string }
interface Routine { id: string; name: string; nextRunAt: number; wakeAt?: number }
interface Run { routineName: string; status: string }
interface MailEdits { to?: string[]; subject?: string; body?: string }
interface OfferedJob { messageId: string; offerId: string }
export interface Form { messageId: string; version: number; holds: unknown }
export interface AiAccount { id: string }
export interface EngineAi { id: string; provider?: string }
type ChosenAi = "web" | "program" | AiAccount | EngineAi;
interface CheckIn { looks: { outcome: { kind: string } }[]; weekUsd: number }
interface Wait { id: string; label: string }
interface Home { home: string | null; reachable: boolean; devices: { id: string; self: boolean }[] }
type VoiceOfAnotherComputer = { id: string } & ({ name: string } | { missing: string });
interface Notified { botId: string; threadId: string; kind: string; body: string; read: boolean }
type Thread = WireBot & { folder: GitFolder };
interface Project { id: string; name: string; copies: { path: string }[] }
interface PointedAt { chats?: WireBot[]; files?: string[] }
interface Remembered { id: string; text: string }
interface Memory { facts: Remembered[]; shared: Remembered[]; review: Remembered[] }
export interface Backup { file: Buffer; password: string }
export interface AppAccount { id: string; identity: string; needsReconnect?: true }
type GoalCard = NonNullable<WireMessage["goalRun"]>;
export interface Used { label: string; turns: number; input: number; output: number; costUsd: number | null; unpriced: number }
interface InboxRow { tab: "needs-you" | "info" | "done"; origin: { botId: string; threadId: string }; card?: OptionCardData }
interface Hit { botId: string; threadId: string; messageId: string }
interface TeamFile { markdown: string }
interface BroughtIn { alreadyAdded?: boolean; bots?: (WireBot & { composio?: boolean })[]; routines?: { name: string; enabled: boolean }[] }
export type SignIn = { authorization: string } | { cookie: string };

export class Person {
  readonly #url: string;
  readonly #live: LiveConnection;
  readonly #ai: PretendAi;
  #sharedBrowser?: string;
  readonly signIn: SignIn;
  readonly webAi: string;

  constructor(url: string, live: LiveConnection, ai: PretendAi, signIn: SignIn, webAi: string) {
    this.#url = url;
    this.#live = live;
    this.#ai = ai;
    this.signIn = signIn;
    this.webAi = webAi;
  }

  async makesBot(name: string, answers: Answers, ai: ChosenAi = "web"): Promise<WireBot> {
    const modelSelection = this.#modelThat(answers, ai), settings = { browserProfile: this.#sharedBrowser };
    return (await this.asks<{ bot: WireBot }>("POST", "/api/bots", { name, modelSelection, settings })).bot;
  }

  async picksBackups(bot: WireBot, ...backups: { answers: Answers; ai: ChosenAi }[]): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { fallback: backups.map(({ answers, ai }) => this.#modelThat(answers, ai)) });
  }

  async opensANewChatWith(bot: WireBot): Promise<WireBot> {
    return (await this.asks<{ bot: WireBot }>("POST", `/api/bots/${bot.id}/tasks`, {})).bot;
  }

  async choosesTheFolderOf(bot: WireBot, { path }: GitFolder): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { cwd: path });
  }

  async threadOf(bot: WireBot, title: string): Promise<Thread> {
    const task = await this.#live.until(`${bot.name} has the thread "${title}"`, async () => {
      const { bots } = await this.asks<{ bots: WireBot[] }>("GET", "/api/bots");
      return bots.find(({ id }) => id === bot.id)!.tasks!.find((one) => one.title === title);
    });
    return { ...bot, threadId: task.threadId, folder: new GitFolder(task.cwd!) };
  }

  async projects(): Promise<Project[]> {
    return (await this.asks<{ projects: Project[] }>("GET", "/api/projects")).projects;
  }

  async whatItRemembers(bot: WireBot): Promise<Memory> {
    return await this.asks("GET", `/api/bots/${bot.id}/library`);
  }

  async makesItForget(bot: WireBot, fact: string): Promise<void> {
    await this.asks("DELETE", `/api/bots/${bot.id}/library/facts/${await this.#idOfFact(bot, fact)}`);
  }

  async approvesTheFact(bot: WireBot, fact: string): Promise<void> {
    await this.asks("POST", `/api/bots/${bot.id}/library/facts/${await this.#idOfFact(bot, fact)}/keep`);
  }

  async #idOfFact(bot: WireBot, fact: string): Promise<string> {
    const { facts, shared, review } = await this.whatItRemembers(bot);
    return [...facts, ...shared, ...review].find(({ text }) => text === fact)!.id;
  }

  async switchesTheSkill(bot: WireBot, name: string, enabled: boolean): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}/skills/${name}`, { enabled });
  }

  async hasReadTheSkill(bot: WireBot, name: string): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}/skills/${name}`, { read: true });
  }

  async sharesOneBrowserWithAllBots(): Promise<void> {
    this.#sharedBrowser = "shared";
    await this.asks("PATCH", "/api/config", { browserProfiles: [{ id: this.#sharedBrowser, name: "Shared" }] });
  }

  #modelThat(answers: Answers, ai: ChosenAi): { instanceId: string; model: string } {
    const { id, provider }: EngineAi = ai === "web" ? { id: this.webAi } : ai === "program" ? { id: "claude" } : ai, model = this.#ai.learns(answers);
    return { instanceId: id, model: provider ? `${provider}/${model}` : model };
  }

  async givesAnAiTo(bot: WireBot, answers: Answers, ai: ChosenAi = "web"): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { modelSelection: this.#modelThat(answers, ai) });
  }

  async turnsTheCheckInOn(answers: Answers, ai: ChosenAi = "web"): Promise<WireBot> {
    const { bots } = await this.asks<{ bots: WireBot[] }>("GET", "/api/bots");
    const mainBot = bots.find(({ defaultBot }) => defaultBot)!;
    await this.givesAnAiTo(mainBot, answers, ai);
    await this.asks("PATCH", "/api/check-in", { enabled: true });
    await this.wantsCheckIns("three a day");
    return mainBot;
  }

  async wantsCheckIns(howOften: "every two hours" | "three a day"): Promise<void> {
    await this.asks("PATCH", "/api/check-in", { looksPerDay: howOften === "every two hours" ? 12 : 3 });
  }

  async checkIn(): Promise<CheckIn> {
    return await this.asks("GET", "/api/check-in");
  }

  async wantsQuiet(from: string, to: string): Promise<void> {
    await this.asks("POST", "/api/check-in/tell-me", { rule: "quiet", text: `${from} to ${to}` });
  }

  async isOfferedAJob(bot: WireBot): Promise<OfferedJob> {
    return await this.#live.until(`${bot.name} offers a job`, async () => (await this.chatWith(bot)).flatMap(({ id, card }) => (card?.jobOffer?.offers ?? [])
      .filter(({ state }) => state === "open").map((offer) => ({ messageId: id, offerId: offer.id })))[0]);
  }

  async startsTheJob(bot: WireBot, { messageId, offerId }: OfferedJob): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/job-offers/${messageId}/${offerId}/start`);
  }

  async opensTheApp(): Promise<Page> {
    await this.asks("PUT", "/api/config", { onboarding: { completedAt: new Date().toISOString(), version: NEWEST_WELCOME } });
    const { code } = await this.asks<{ code: string }>("POST", "/api/auth/pairing", { scopes: ["admin", "client"] });
    const { openWindow } = await import("./window.ts");
    const app = await openWindow(`${this.#url}/pair#code=${code}`);
    await app.getByRole("button", { name: "Connect" }).click();
    return app;
  }

  async opensAPretendPage(): Promise<PretendPage> {
    const page = new PretendPage(this.#url, this);
    onTestFinished(() => page.isOffline());
    await page.isOnline();
    return page;
  }

  async findsOut(what: string, checks: () => Promise<void>): Promise<void> {
    let whyNotYet: Error | undefined;
    await this.#live.until(what, () => checks().then(() => true, (error: Error) => { whyNotYet = error; return false; }), LOOKS_AGAIN_AFTER_MS)
      .catch((error: Error) => { throw new Error(`${error.message}\n${whyNotYet?.message ?? ""}`, { cause: whyNotYet ?? error }); });
  }

  async watchesLive(): Promise<LiveConnection> {
    const live = new LiveConnection();
    await live.open(this.#url, { ...this.signIn });
    onTestFinished(() => live.close());
    return live;
  }

  async looksAtTheAppAgain(): Promise<void> {
    await this.asks("GET", "/api/boot");
  }

  async adds(service: PretendService): Promise<void> {
    await this.asks("POST", "/api/mcp/servers", { name: service.name, type: "http", url: await service.opens() });
    await this.asks("PATCH", `/api/mcp/servers/${service.name}`, { enabled: true });
    onTestFinished(async () => { await this.asks("DELETE", `/api/mcp/servers/${service.name}`); });
  }

  async removesThePhone({ token }: PretendPhone): Promise<void> {
    const { devices } = await this.asks<{ devices: { id: string; name: string }[] }>("GET", "/api/mobile/devices");
    await this.asks("DELETE", `/api/mobile/devices/${devices.find(({ name }) => name === token)!.id}`);
  }

  async addsABrokenToolServer(name: string): Promise<void> {
    await this.asks("POST", "/api/mcp/servers", { name, command: process.execPath, args: ["-e", "process.exit(1)"] });
    await this.asks("PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  }

  async signsInToTheToolServer({ name }: PretendService): Promise<void> {
    const { auth } = await this.asks<{ auth: { authorizationUrl: string } }>("POST", `/api/mcp/servers/${name}/sign-in`);
    const back = await fetch(auth.authorizationUrl);
    if (!back.ok) throw new Error(`the sign-in to ${name} ended with ${back.status}: ${await back.text()}`);
  }

  async takesItsToolServersAway(bot: WireBot): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] });
  }

  async waitsUntilFree(bot: WireBot): Promise<void> {
    await this.#live.until(`${bot.name} is free`, async () => (await this.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.find(({ id, busy }) => id === bot.id && !busy));
  }

  async writes(bot: WireBot, text: string): Promise<void> {
    await this.waitsUntilFree(bot);
    await this.writesMeanwhile(bot, text);
  }

  async writesMeanwhile(bot: WireBot, text: string): Promise<void> {
    await this.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text });
  }

  async pointsAt(bot: WireBot, text: string, { chats = [], files = [] }: PointedAt): Promise<void> {
    await this.waitsUntilFree(bot);
    const refs = [...chats.map(({ threadId }) => ({ kind: "thread", threadId })), ...files.map((path) => ({ kind: "file", path }))];
    await this.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, refs });
  }

  async findsAFileToPointAt(bot: WireBot, name: string): Promise<string> {
    const { files } = await this.asks<{ files: { path: string; name: string }[] }>("GET", `/api/threads/${bot.threadId}/reference-files?q=${name}`);
    return files.find((file) => file.name === name)!.path;
  }

  async forwards(from: WireBot, message: WireMessage, to: WireBot, note: string): Promise<void> {
    const { forwarded, attachments } = await this.asks<{ forwarded: unknown; attachments: string[] }>("POST", `/api/threads/${from.threadId}/messages/${message.id}/forward`, {});
    await this.asks("POST", `/api/bots/${to.id}/messages`, { threadId: to.threadId, text: [note, ...attachments].join("\n\n"), forwarded });
  }

  async wholeChat(threadId: string): Promise<{ messages: WireMessage[]; activeLeafId: string | null }> {
    return await this.asks("GET", `/api/threads/${threadId}/messages?limit=${WHOLE_CHAT}`);
  }

  async chatWith(bot: WireBot): Promise<WireMessage[]> {
    return (await this.asks<{ messages: WireMessage[] }>("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
  }

  async hasHeard(bot: WireBot, text: string): Promise<WireMessage[]> {
    return (await this.chatWith(bot)).filter((message) => message.role === "bot" && message.text === text);
  }

  async sees(bot: WireBot, text: string, times = 1): Promise<WireMessage> {
    return await this.#live.until(`${bot.name} says "${text}", ${times} times`, async () => (await this.hasHeard(bot, text))[times - 1]);
  }

  async seesTheEndOfTheTurn(bot: WireBot, text: string): Promise<void> {
    await this.#live.until(`the turn of ${bot.name} ends with "${text}"`, async () => (await this.hasHeard(bot, text)).some(({ turnSucceeded }) => turnSucceeded));
  }

  async isNotified(bot: WireBot, text: string): Promise<void> {
    await this.#live.until(`a notification of ${bot.name} says "${text}"`, async () => (await this.asks<{ notifications: { botId: string; body: string }[] }>("GET", "/api/notifications")).notifications.some(({ botId, body }) => botId === bot.id && body === text));
  }

  async isTold(bot: WireBot, what: string): Promise<void> {
    await this.#live.until(`the chat with ${bot.name} says "${what}"`, async () => (await this.chatWith(bot)).some(({ tool }) => tool?.name.includes(what)));
  }

  async seesHowAMessageStands(bot: WireBot, state: NonNullable<WireMessage["toBot"]>["state"]): Promise<void> {
    await this.#live.until(`the newest message of ${bot.name} to another bot is "${state}"`, async () => (await this.chatWith(bot)).findLast(({ toBot }) => toBot)?.toBot?.state === state);
  }

  async seesTheResultOfWorkApart(bot: WireBot, text: string): Promise<void> {
    await this.#live.until(`the chat with ${bot.name} shows the result "${text}" of work it did apart`, async () => (await this.chatWith(bot)).some((message) => message.automation && message.text?.includes(text)));
  }

  async isAskedOnACard(bot: WireBot, after?: OptionCardData): Promise<OptionCardData> {
    return await this.#live.until(`${bot.name} asks on a card`, async () => (await this.chatWith(bot)).find(({ card }) => card && !card.answered && card.requestId !== after?.requestId)?.card);
  }

  async isAskedUntil(bot: WireBot, hasHappened: () => Promise<boolean>): Promise<OptionCardData | undefined> {
    const { card } = await this.#live.until(`${bot.name} asks on a card, or the step has happened`, async () => {
      if (await hasHappened()) return { card: undefined };
      const open = (await this.chatWith(bot)).find(({ card }) => card && !card.answered)?.card;
      return open && { card: open };
    });
    return card;
  }

  async isShownTheMail(bot: WireBot): Promise<OptionCardData> {
    const asked = await this.isAskedOnACard(bot);
    if (!asked.email) throw new Error(`${bot.name} asked "${asked.title}" before the mail was shown`);
    return asked;
  }

  async saysYes(bot: WireBot, { requestId, revision }: OptionCardData, edits?: MailEdits): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/respond`, { requestId, revision, edits, behavior: "allow" });
  }

  async typesYes(bot: WireBot, { requestId }: OptionCardData): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow", typedYes: "yes" });
  }

  async saysNo(bot: WireBot, { requestId }: OptionCardData): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "deny" });
  }

  async changesTheMail(bot: WireBot, { requestId, revision }: OptionCardData, edits: MailEdits): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/respond`, { requestId, revision, edits, behavior: "answer" });
  }

  async cardShows(bot: WireBot, { requestId }: OptionCardData, what: string, isShown: (card: OptionCardData) => boolean): Promise<OptionCardData> {
    return await this.#live.until(`the card of ${bot.name} shows ${what}`, async () => {
      const card = (await this.chatWith(bot)).find((message) => message.card?.requestId === requestId)?.card;
      return card && isShown(card) && card;
    });
  }

  async answers(bot: WireBot, { requestId }: OptionCardData, message: string): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "answer", message });
  }

  async isShownAForm(bot: WireBot, version = 1): Promise<Form> {
    const { id, ui } = await this.#live.until(`${bot.name} shows a form, version ${version}`, async () => (await this.chatWith(bot)).findLast((message) => message.ui?.version === version));
    return { messageId: id, version, holds: ui!.dataModel };
  }

  async fillsIn(bot: WireBot, { messageId, version }: Form, componentId: string, value: unknown): Promise<void> {
    await this.asks("POST", `/api/bots/${bot.id}/ui-input`, { threadId: bot.threadId, uiInput: { messageId, version, componentId, value } });
  }

  async presses(bot: WireBot, { messageId, version }: Form, componentId: string, sendId: string = randomUUID()): Promise<void> {
    await this.waitsUntilFree(bot);
    await this.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, sendId, uiAction: { messageId, version, componentId } });
  }

  async seesTheBotOfAnotherComputer({ id, name }: WireBot): Promise<void> {
    await this.#live.until(`${name} stands in the list, and its computer is on`, async () => (await this.asks<{ bots: (WireBot & { deviceOffline?: boolean })[] }>("GET", "/api/bots?messages=0")).bots.some((bot) => bot.id === id && bot.deviceOffline === false));
  }

  async makesThisComputerHome(): Promise<void> {
    const { devices } = await this.asks<Home>("GET", "/api/home");
    const home = devices.find(({ self }) => self)!.id;
    const { confirm } = await this.asks<{ confirm?: string }>("GET", `/api/home/plan?home=${home}`);
    await this.asks("PUT", "/api/home", { home, confirm });
  }

  async seesTheMainBotOn(which: "this computer" | "another computer"): Promise<WireBot> {
    return await this.#live.until(`the only main bot is on ${which}`, async () => {
      const mainBots = (await this.asks<{ bots: (WireBot & { device?: { id: string } })[] }>("GET", "/api/bots?messages=0")).bots.filter(({ defaultBot }) => defaultBot);
      return mainBots.length === 1 && (mainBots[0]!.device === undefined) === (which === "this computer") && mainBots[0]!;
    }, LOOKS_AGAIN_AFTER_MS);
  }

  async seesHomeOnAnotherComputer(): Promise<void> {
    await this.#live.until("this computer knows which one is Home, and reaches it", async () => {
      const { home, reachable, devices } = await this.asks<Home>("GET", "/api/home");
      return reachable && devices.some(({ id, self }) => id === home && !self);
    }, LOOKS_AGAIN_AFTER_MS);
  }

  async seesAnotherComputer(): Promise<void> {
    await this.#live.until("another computer is on", async () => (await this.asks<{ devices: { self: boolean; online: boolean }[] }>("GET", "/api/devices")).devices.some(({ self, online }) => !self && online), LOOKS_AGAIN_AFTER_MS);
  }

  async letsBotsUseTheOtherComputer(may: "always" | "ask" | "never"): Promise<void> {
    await this.asks("PUT", `/api/computer-use/${await this.theOtherComputer()}`, { may });
  }

  async theOtherComputer(): Promise<string> {
    return (await this.asks<Home>("GET", "/api/home")).devices.find(({ self }) => !self)!.id;
  }

  async rentsDesktops(key: string, bots: readonly WireBot[]): Promise<{ id: string }> {
    const { computer } = await this.asks<{ computer: { id: string; alias: string } }>("POST", "/api/computers", { kind: "e2b", name: "Rented", address: "", secret: key });
    for (const { id } of bots) await this.asks("PATCH", `/api/bots/${id}`, { vpsAlias: computer.alias, browser: false });
    return computer;
  }

  async usesTheDesktopOf({ id }: WireBot): Promise<void> {
    await this.#reads("POST", `/api/bots/${id}/computer/provision`, {}).catch(() => {});
  }

  async givesUpTheDesktops({ id }: { id: string }): Promise<void> {
    await this.asks("DELETE", `/api/computers/${id}`);
  }

  async movesToTheOtherComputer(bot: WireBot): Promise<void> {
    const deviceId = await this.theOtherComputer();
    const { confirm } = await this.asks<{ confirm?: string }>("GET", `/api/device-moves/${bot.id}/plan?deviceId=${deviceId}`);
    await this.asks("POST", `/api/device-moves/${bot.id}`, { deviceId, confirm });
  }

  async seesTheMoveOf(bot: WireBot, ended: "moved" | "failed"): Promise<void> {
    await this.#live.until(`the move of ${bot.name} has ${ended}`, async () => (await this.asks<{ move?: { state: string } }>("GET", `/api/device-moves/${bot.id}`)).move?.state === ended, LOOKS_AGAIN_AFTER_MS);
  }

  async botsThatLiveHere(): Promise<string[]> {
    const { bots } = await this.asks<{ bots: (WireBot & { device?: unknown; movedTo?: unknown })[] }>("GET", "/api/bots?messages=0");
    return bots.filter(({ device, movedTo }) => !device && !movedTo).map(({ name }) => name);
  }

  async opensAThreadIn({ path }: GitFolder, bot: WireBot, title: string): Promise<WireBot> {
    const { task } = await this.asks<{ task: { threadId: string } }>("POST", `/api/bots/${bot.id}/tasks`, { title, cwd: path, select: false });
    return { ...bot, threadId: task.threadId };
  }

  async movesTheThreadTo(computer: string, { id, threadId }: WireBot): Promise<void> {
    await this.asks("POST", `/api/bots/${id}/tasks/${threadId}/device`, { device: computer });
  }

  async seesTheThreadHave(ended: "moved" | "stayed", thread: WireBot, times = 1): Promise<void> {
    await this.#live.until(`the chat of ${thread.name} says that it ${ended}`, async () => (await this.chatWith(thread)).filter(({ event }) => event?.kind === "moved" && event.state === ended).length >= times, LOOKS_AGAIN_AFTER_MS);
  }

  async logins(): Promise<string[]> {
    return (await this.asks<{ logins: { site: string }[] }>("GET", "/api/logins")).logins.map(({ site }) => site).toSorted();
  }

  async seesTheKeyOfTheirOwnAi(last4: string | undefined): Promise<void> {
    await this.#live.until(`the settings show the key ending in ${last4 ?? "nothing"}`, async () => (await this.asks<{ openaiCompat: { last4?: string } }>("GET", "/api/config")).openaiCompat.last4 === last4);
  }

  async letsTheBotSpeakWith(bot: WireBot, voice: string): Promise<void> {
    await this.asks("PUT", "/api/voice/presets/in-use", { id: "computer" });
    await this.asks("PATCH", `/api/bots/${bot.id}`, { voices: { own: voice } });
  }

  async seesTheVoiceOfAnotherComputer(voice: string, how: { name: string } | { missing: string }): Promise<void> {
    await this.#live.until(`the voice settings show ${voice} as ${JSON.stringify(how)}`, async () => {
      const { inUse } = await this.asks<{ inUse: { own?: { fromElsewhere?: VoiceOfAnotherComputer[] } } }>("GET", "/api/voice/presets/in-use/voices");
      return inUse.own?.fromElsewhere?.some((one) => one.id === voice && Object.entries(how).every(([word, value]) => Object.entries(one).some(([key, said]) => key === word && said === value)));
    }, LOOKS_AGAIN_AFTER_MS);
  }

  async addsToTheWork(bot: WireBot, text: string): Promise<void> {
    const { queueId } = await this.asks<{ queueId: string }>("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, followUp: "queue" });
    await this.asks("POST", `/api/bots/${bot.id}/queue/${queueId}/steer`, { threadId: bot.threadId });
  }

  async seesWaiting(bot: WireBot): Promise<Waiting[]> {
    const { botQueuedMessages } = await this.asks<{ botQueuedMessages: Record<string, Waiting[]> }>("GET", "/api/bots?messages=0");
    return botQueuedMessages[bot.threadId] ?? [];
  }

  async takesBack(bot: WireBot, { queueId }: Waiting): Promise<void> {
    await this.asks("DELETE", `/api/bots/${bot.id}/queue/${queueId}`, { threadId: bot.threadId });
  }

  async setsAGoal(bot: WireBot, goal: string): Promise<void> {
    await this.waitsUntilFree(bot);
    await this.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: goal, mode: "goal" });
  }

  async seesTheGoalEnd(bot: WireBot, status: GoalCard["status"]): Promise<GoalCard> {
    return await this.#live.until(`the goal of ${bot.name} ends as "${status}"`, async () => (await this.#goalOf(bot)).find((card) => card.status === status));
  }

  async #goalOf(bot: WireBot): Promise<GoalCard[]> {
    return (await this.chatWith(bot)).flatMap(({ goalRun }) => goalRun ?? []);
  }

  async whatWasUsed(by: "bot" | "user", name: string): Promise<Used | undefined> {
    return (await this.asks<{ groups: Used[] }>("GET", `/api/usage?groupBy=${by}`)).groups.find(({ label }) => label === name);
  }

  async searches(word: string): Promise<Hit[]> {
    return (await this.asks<{ hits: Hit[] }>("GET", `/api/search?q=${encodeURIComponent(word)}`)).hits;
  }

  async newestMessagesOf({ threadId }: WireBot, count: number): Promise<WireMessage[]> {
    return (await this.asks<{ messages: WireMessage[] }>("GET", `/api/threads/${threadId}/messages?limit=${count}`)).messages;
  }

  async opensTheChatAt({ threadId, messageId }: Hit, count: number): Promise<WireMessage[]> {
    return (await this.asks<{ messages: WireMessage[] }>("GET", `/api/threads/${threadId}/messages?around=${messageId}&limit=${count}`)).messages;
  }

  async needsYou(): Promise<{ botId?: string; threadId?: string }[]> {
    return (await this.asks<{ items: { botId?: string; threadId?: string }[] }>("GET", "/api/needs-you")).items;
  }

  async findsInTheInbox(tab: InboxRow["tab"], words: string): Promise<InboxRow> {
    return await this.#live.until(`"${words}" stands in the inbox under "${tab}"`, async () => (await this.inboxUnder(tab)).find((row) => JSON.stringify(row).includes(words)));
  }

  async inboxUnder(tab: InboxRow["tab"]): Promise<InboxRow[]> {
    return (await this.asks<{ rows: InboxRow[] }>("GET", "/api/inbox")).rows.filter((row) => row.tab === tab);
  }

  async answersFromTheInbox({ card, origin }: InboxRow, message: string): Promise<void> {
    await this.asks("POST", `/api/threads/${origin.threadId}/respond`, { requestId: card!.requestId, behavior: "answer", message });
  }

  async seesItWait(text: string): Promise<void> {
    await this.#live.shows(`"text":${JSON.stringify(text)}`);
  }

  async everythingAboutTheBots(): Promise<{ bots: WireBot[]; routines: unknown[]; servers: unknown }> {
    const { bots } = await this.asks<{ bots: WireBot[] }>("GET", "/api/bots?messages=0"), { routines } = await this.asks<{ routines: unknown[] }>("GET", "/api/routines");
    const { servers } = await this.asks<{ servers: unknown }>("GET", "/api/mcp/servers");
    return { bots, routines, servers };
  }

  async savesAsATeamFile(bots: WireBot[]): Promise<TeamFile> {
    return await this.asks("POST", "/api/teams/export", { format: "package", botIds: bots.map(({ id }) => id) });
  }

  async bringsInATeam(file: unknown): Promise<BroughtIn> {
    return await this.asks("POST", "/api/teams/import", file);
  }

  async isKnownAs(aboutMe: string): Promise<void> {
    await this.asks("PATCH", "/api/config", { profile: { aboutMe } });
  }

  async stops(bot: WireBot): Promise<void> {
    await this.asks("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  }

  async stopsTheCommand({ id, threadId }: WireBot, label: string): Promise<void> {
    const commands = async () => (await this.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.find((bot) => bot.id === id)?.tasks?.find((task) => task.threadId === threadId)?.commands ?? [];
    const command = await this.#live.until(`the person sees ${label} running`, async () => (await commands()).find((one) => one.label === label && one.canStop));
    await this.asks("POST", `/api/threads/${threadId}/commands/${command.id}/stop`);
  }

  async choosesMode(mode: "auto" | "full" | "supervised"): Promise<void> {
    await this.asks("PUT", "/api/config", { permissions: { mode } });
  }

  async addsRule(list: "askFirst" | "neverAsk", rule: string): Promise<void> {
    await this.asks("POST", "/api/permission-rules", { list, rule });
  }

  async removesRule(list: "askFirst" | "neverAsk", rule: string): Promise<void> {
    await this.asks("PATCH", "/api/permission-rules", { list, from: rule, to: "" });
  }

  async savesLogin(host: string, username: string, password: string, bots: WireBot[]): Promise<void> {
    const sealed = await sealsValues(await this.#sealKey(), "login.create", [host, username], { password });
    await this.asks("POST", "/api/logins", { site: host, username, sealed, bots: bots.map(({ id }) => id) });
  }

  async savesKey(label: string, value: string, bots: WireBot[]): Promise<void> {
    const sealed = await sealsValues(await this.#sealKey(), "vault.secret", [label.toLowerCase()], { value });
    await this.asks("POST", "/api/saved-secrets", { label, sealed, bots: bots.map(({ id }) => id) });
  }

  async connectsTheirOwnAi(url: string, key: string): Promise<AiAccount> {
    const path = "openaiCompat.key";
    const sealed = await sealsValues(await this.#sealKey(), "config", [path], { [path]: key });
    await this.asks("PATCH", "/api/config", { openaiCompat: { url }, sealed, sealedPaths: [path] });
    return { id: "openaiCompat" };
  }

  async choosesTheVoiceService(service: "deepgram", key: string): Promise<void> {
    const path = "tts.deepgramKey";
    const sealed = await sealsValues(await this.#sealKey(), "config", [path], { [path]: key });
    await this.asks("PATCH", "/api/config", { sealed, sealedPaths: [path] });
    await this.asks("PATCH", "/api/voice/settings", { callService: service });
  }

  async calls(bot: WireBot): Promise<Call> {
    const { call } = await this.asks<{ call: { callId: string } }>("POST", "/api/voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "web" });
    return await Call.isOpenedOn(this.#url, call.callId, this);
  }

  async connectsClaudeWithAPaidKey(displayName: string): Promise<AiAccount> {
    const provider = "custom-anthropic", sealed = await sealsValues(await this.#sealKey(), "model-provider", [provider], { key: "pretend-paid-key" });
    const { instanceId } = await this.asks<{ instanceId: string }>("POST", "/api/model-providers/connect", {
      provider, displayName, sealed, fields: { baseUrl: "http://127.0.0.1:9" }, models: this.#ai.models,
    });
    return { id: instanceId };
  }

  async typesTheSecretOnTheCard(bot: WireBot, secret: string): Promise<void> {
    await this.#answersTheSecretCard(bot, secret, { remember: true });
  }

  async typesTheLoginOnTheCard(bot: WireBot, username: string, password: string, { remember }: { remember: boolean }): Promise<void> {
    await this.#answersTheSecretCard(bot, JSON.stringify({ password }), { username, remember });
  }

  async #answersTheSecretCard(bot: WireBot, secret: string, fields: { username?: string; remember: boolean }): Promise<void> {
    const { id: messageId, secret: card } = await this.#live.until(`${bot.name} asks for a secret`, async () => (await this.chatWith(bot)).find((message) => message.secret && !message.secret.savedAt));
    const { id: botId, threadId } = bot;
    const sealed = await sealsForCard(await this.#sealKey(), { botId, threadId, messageId, requestKey: card!.requestKey!, remember: fields.remember }, secret);
    await this.asks("POST", `/api/bots/${botId}/secret-cards/${messageId}/save`, { threadId, sealed, ...fields });
  }

  async makesABackup(password: string): Promise<Backup> {
    const { id } = await this.asks<{ id: string }>("POST", "/api/workspace-backup/export", { password });
    const response = await fetch(`${this.#url}/api/workspace-backup/download/${id}`, { headers: this.signIn });
    return { file: Buffer.from(await response.arrayBuffer()), password };
  }

  async opensABackup({ file, password }: Backup): Promise<{ id: string; summary: { exclusions: string[] } }> {
    const sent = await fetch(`${this.#url}/api/workspace-backup/upload`, { method: "POST", headers: { ...this.signIn, "content-type": "application/octet-stream" }, body: new Uint8Array(file) });
    const { id } = await sent.json() as { id: string };
    return await this.asks("POST", "/api/workspace-backup/preview", { id, password });
  }

  async bringsBack(backup: Backup): Promise<void> {
    const { id } = await this.opensABackup(backup);
    await this.asks("POST", "/api/workspace-backup/restore", { id, confirmation: "REPLACE" });
  }

  async uploads(name: string, type: string, bytes: Buffer, uploadId: string = randomUUID()): Promise<{ path: string; line: string }> {
    const address = type.startsWith("image/") ? `/api/attachments?uploadId=${uploadId}` : `/api/files?name=${name}&uploadId=${uploadId}`;
    const saved = await fetch(this.#url + address, { method: "POST", headers: { ...this.signIn, "content-type": type }, body: new Uint8Array(bytes) });
    const { path, error } = await saved.json() as { path: string; error?: string };
    if (error) throw new Error(error);
    return { path, line: `<attached-${type.startsWith("image/") ? "image" : "file"} path="${path}" name="${name}" />` };
  }

  async sendsAPicture(bot: WireBot, picture: Buffer, words: string): Promise<void> {
    await this.writes(bot, `${words}\n${(await this.uploads("picture.gif", "image/gif", picture)).line}`);
  }

  async isRefusedAFileOf(bot: WireBot, message: WireMessage, path: string): Promise<string> {
    return await this.isRefused("POST", `/api/threads/${bot.threadId}/messages/${message.id}/file`, { path });
  }

  async opensAFileOf(bot: WireBot, message: WireMessage, path: string): Promise<Buffer> {
    const response = await fetch(`${this.#url}/api/threads/${bot.threadId}/messages/${message.id}/file`, { method: "POST", headers: { ...this.signIn, "content-type": "application/json" }, body: JSON.stringify({ path }) });
    return Buffer.from(await response.arrayBuffer());
  }

  async pictureIn(bot: WireBot): Promise<Buffer> {
    const [, name] = (await this.chatWith(bot)).map(({ text }) => /attachments\/([^"]+)"/.exec(text ?? "")).find(Boolean)!;
    const response = await fetch(`${this.#url}/api/attachments/${name}`, { headers: this.signIn });
    return Buffer.from(await response.arrayBuffer());
  }

  async #sealKey(): Promise<SealKey> {
    return (await this.asks<{ sealKey: SealKey }>("GET", "/api/seal-key")).sealKey;
  }

  async makesRoutine(bot: WireBot, name: string, prompt: string, { day, timeZone }: Every): Promise<void> {
    const [hour, minute] = day.split(":").map(Number);
    await this.asks("POST", "/api/routines", { botId: bot.id, name, prompt, schedule: { type: "cron", expression: `${minute} ${hour} * * *`, timeZone } });
  }

  async makesRoutineForNewMail(bot: WireBot, name: string, prompt: string, { day, timeZone }: Every): Promise<void> {
    const [hour, minute] = day.split(":").map(Number);
    await this.asks("POST", "/api/routines", { botId: bot.id, name, prompt, checks: ["mail"], access: "read-and-draft", schedule: { type: "cron", expression: `${minute} ${hour} * * *`, timeZone } });
  }

  async makesRoutineEvery(minutes: number, bot: WireBot, name: string, prompt: string): Promise<void> {
    await this.asks("POST", "/api/routines", { botId: bot.id, name, prompt, schedule: { type: "interval", everyMinutes: minutes } });
  }

  async notificationsOf(bot: WireBot): Promise<Notified[]> {
    return (await this.asks<{ notifications: Notified[] }>("GET", "/api/notifications")).notifications.filter(({ botId }) => botId === bot.id);
  }

  async silences(bot: WireBot): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { notifications: false });
  }

  async makesAWebAddress(bot: WireBot, name: string, prompt: string): Promise<WebAddress> {
    return new WebAddress((await this.asks<{ credential: { url: string } }>("POST", "/api/webhooks", { name, prompt, botId: bot.id })).credential.url);
  }

  async givesAnotherKeyTo(name: string): Promise<WebAddress> {
    const { webhooks } = await this.asks<{ webhooks: { id: string; name: string }[] }>("GET", "/api/webhooks");
    const { id } = webhooks.find((one) => one.name === name)!;
    return new WebAddress((await this.asks<{ credential: { url: string } }>("POST", `/api/webhooks/${id}/rotate`)).credential.url);
  }

  async talksOnTelegram(bot: WireBot, telegram: PretendTelegram, as: Somebody): Promise<void> {
    const { pairCode } = await this.asks<{ pairCode: string }>("PUT", `/api/bots/${bot.id}/messengers/telegram`, { token: telegram.key });
    onTestFinished(async () => { await this.asks("DELETE", `/api/bots/${bot.id}/messengers/telegram`); });
    telegram.writes(as, `/start ${pairCode}`);
    await telegram.shows(as, "");
  }

  async talksOnDiscord(bot: WireBot, discord: PretendDiscord): Promise<void> {
    const { pairCode } = await this.asks<{ pairCode: string }>("PUT", `/api/bots/${bot.id}/messengers/discord`, { token: discord.key });
    await discord.writes(pairCode);
    await discord.shows("");
  }

  async groupChatOf(bot: WireBot, { title }: Group): Promise<WireBot> {
    return await this.#live.until(`${bot.name} has a chat for the group ${title}`, async () => {
      const task = (await this.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.find(({ id }) => id === bot.id)?.tasks?.find((one) => one.title === title);
      return task && { ...bot, threadId: task.threadId };
    });
  }

  async letsItReadOtherChats(bot: WireBot, isAllowed: boolean): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { readsOtherChats: isAllowed });
  }

  async archives(bot: WireBot): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { hidden: true });
  }

  async takesOutOfTheArchive(bot: WireBot): Promise<void> {
    await this.asks("PATCH", `/api/bots/${bot.id}`, { hidden: false });
  }

  async looksAtTheModelsOf(...instanceIds: string[]): Promise<void> {
    await this.asks("POST", "/api/instances/refresh-models", { instanceIds });
  }

  async choosesTheSpeedOf({ id, modelSelection }: WireBot, speed: "fast" | "normal"): Promise<void> {
    await this.asks("PATCH", `/api/bots/${id}`, { modelSelection: { ...modelSelection, ...(speed === "fast" ? { fastMode: true } : {}) } });
  }

  async reads(bot: WireBot): Promise<void> {
    await this.asks("POST", `/api/bots/${bot.id}/read`, { threadId: bot.threadId });
  }

  async pausesRoutine(name: string): Promise<void> {
    await this.asks("PATCH", await this.#addressOfRoutine(name), { enabled: false });
  }

  async capsTheWeekOf(kind: "bot" | "routine", id: string, usd: number): Promise<void> {
    await this.asks("PUT", "/api/usage/caps", { kind, id, usd });
  }

  async setsTheWeeklyAllowance(usd: number): Promise<void> {
    await this.asks("PUT", "/api/usage/allowance", { usd });
  }

  async hasUsedUpTheWeek(): Promise<void> {
    await this.#live.until("the weekly allowance is used up", async () => (await this.asks<{ level: string }>("GET", "/api/usage/allowance")).level === "over");
  }

  async topsUpTheWeek(usd: number): Promise<void> {
    await this.asks("POST", "/api/usage/allowance/top-up", { usd });
  }

  async turnsSaverModeOn(): Promise<void> {
    await this.asks("POST", "/api/usage/allowance/saver", { on: true });
  }

  async startsRoutine(name: string): Promise<void> {
    await this.asks("POST", `${await this.#addressOfRoutine(name)}/run`);
  }

  async deletesRoutine(name: string): Promise<void> {
    await this.asks("DELETE", await this.#addressOfRoutine(name));
  }

  async runsOf(name: string): Promise<string[]> {
    const { runs } = await this.asks<{ runs: Run[] }>("GET", "/api/routines");
    return runs.filter((run) => run.routineName === name).map(({ status }) => status);
  }

  async seesTheRoutineMissed(name: string): Promise<void> {
    await this.#live.until(`the routine "${name}" shows as missed`, async () => (await this.runsOf(name)).includes("missed"));
  }

  async cancelsWait(label: string): Promise<void> {
    const { waits } = await this.asks<{ waits: Wait[] }>("GET", "/api/waits");
    await this.asks("POST", `/api/waits/${waits.find((wait) => wait.label === label)!.id}/cancel`);
  }

  async letsTheRoutineLook(name: string, clock: Clock): Promise<void> {
    const { nextRunAt, wakeAt = nextRunAt } = await this.#routine(name), dueAt = Math.min(nextRunAt, wakeAt);
    const isHeldAfterAStart = dueAt <= clock.now();
    await clock.goesOnTo(isHeldAfterAStart ? clock.now() + A_MINUTE_MS : dueAt + A_SECOND_MS, { mayCallsStayOpen: true });
    await this.#live.until(`the routine "${name}" is done looking`, async () => {
      const now = await this.#routine(name), isLooking = now.wakeAt === undefined && now.nextRunAt > clock.now();
      return !isLooking;
    }, LOOKS_AGAIN_AFTER_MS);
  }

  async sitesThatKnow(bot: WireBot): Promise<string[]> {
    return (await this.asks<{ sites: { site: string }[] }>("GET", `/api/browser-sites?bot=${bot.id}`)).sites.map(({ site }) => site);
  }

  async signsOutOf(site: string, bot: WireBot): Promise<void> {
    await this.asks("POST", "/api/browser-sites/sign-out", { bot: bot.id, site });
  }

  async letsBotsOpenThisNetwork(isAllowed: boolean): Promise<void> {
    await this.asks("PATCH", "/api/config", { browserEngine: { egress: { localNetwork: isAllowed } } });
  }

  async idOfRoutine(name: string): Promise<string> {
    return (await this.#routine(name)).id;
  }

  async #routine(name: string): Promise<Routine> {
    const { routines } = await this.asks<{ routines: Routine[] }>("GET", "/api/routines");
    return routines.find((routine) => routine.name === name)!;
  }

  async #addressOfRoutine(name: string): Promise<string> {
    return `/api/routines/${await this.idOfRoutine(name)}`;
  }

  async startsSigningInTo(app: PretendApp, again?: AppAccount): Promise<{ handle: string; url: string }> {
    return await this.asks("POST", `/api/connectors/apps/${app.name}/sign-in`, { replaces: again?.id });
  }

  async signsInTo(app: PretendApp, account: string, again?: AppAccount): Promise<void> {
    const { handle, url } = await this.startsSigningInTo(app, again);
    await this.asks("POST", `/api/connectors/sign-ins/${handle}`, { address: app.signsIn(account, url) });
  }

  async appAccounts(): Promise<AppAccount[]> {
    return (await this.asks<{ accounts: AppAccount[] }>("GET", "/api/connectors/accounts")).accounts;
  }

  async isRefused(method: string, address: string, body?: unknown): Promise<string> {
    return await this.#reads(method, address, body).then(() => { throw new Error(`${method} ${address} was not refused`); }, (refusal: Error) => refusal.message);
  }

  async everythingTheServerAnswers(): Promise<Record<string, string>> {
    const { bots } = await this.asks<{ bots: WireBot[] }>("GET", "/api/bots");
    const addresses = [
      "/api/boot", "/api/config", "/api/notifications", "/api/logins", "/api/saved-secrets",
      ...bots.flatMap(({ threadId }) => ["messages?limit=100", "export?format=markdown", "export?format=json", "evidence"].map((page) => `/api/threads/${threadId}/${page}`)),
    ];
    return Object.fromEntries(await Promise.all(addresses.map(async (address) => [`the answer of ${address}`, await this.#reads("GET", address)])));
  }

  async asks<Answer>(method: string, address: string, body?: unknown): Promise<Answer> {
    return JSON.parse(await this.#reads(method, address, body)) as Answer;
  }

  async #reads(method: string, address: string, body?: unknown): Promise<string> {
    const response = await fetch(this.#url + address, {
      method,
      headers: { ...this.signIn, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = await response.text();
    if (!response.ok) throw new Error(`${method} ${address} was answered with ${response.status}: ${answer}`);
    return answer;
  }
}
