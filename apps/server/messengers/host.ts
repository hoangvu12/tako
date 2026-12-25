// Security: tokens stay in this process and the encrypted store. Only the owner, who sent the pairing code, writes to the
// bot directly; a group reaches it only once the owner added the bot there or said yes in the app, and its conversation
// is locked (group-fence.ts).
import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import { z } from "zod";
import { MESSENGER_LABELS, MESSENGER_PLATFORMS, isMessengerPlatform, type MessengerPlatform, type MessengerStatus, type MessengersStatus } from "../../../packages/shared/messengers.ts";
import { MESSENGER_TOOL_PATH } from "../drivers/agents-messenger-tool.ts";
import type { json as sendJson } from "../harness/http.ts";
import { HELD_SECRET_MASK } from "../redact.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { SavedSecretsKey } from "../saved-secrets.ts";
import { createMessengerBridge, lastWroteFrom, type MessengerBridgeDeps, type MessengerTransport } from "./bridge.ts";
import { createDiscordApi, createDiscordGateway, createDiscordTransport, deferDiscordChoice, readDiscordInteraction, readDiscordReaction, discordInviteUrl, discordMe, DiscordError, DISCORD_TOKEN, readDiscordMessage, type DiscordApi } from "./discord.ts";
import { MessengerSecretStore, MessengerSecretsUnavailable, type MessengerLink } from "./secrets.ts";
import { MessengerState } from "./state.ts";
import { scrubHeldSecrets } from "../redact.ts";
import { splitMessage } from "./text.ts";
import { createTelegramApi, createTelegramPoller, createTelegramTransport, readTelegramUpdate, telegramMe, TelegramError, TELEGRAM_TOKEN, type TelegramApi } from "./telegram.ts";

const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PAIR_MISSES = 20;
/** What Telegram's command menu lists; the bridge reads them (apps/server/messengers/bridge.ts). */
export const TELEGRAM_COMMANDS: ReadonlyArray<{ command: string; description: string }> = [
  { command: "reset", description: "Start this conversation over. Memory carries over" },
];
const OUR_EARLIER_COMMANDS = ["new", "compact"];

type FromServer = "botOf" | "mainThread" | "findGroupThread" | "openGroupThread" | "groupOf" | "busy" | "clear" | "send" | "messages" | "mark" | "answerCard" | "saveAttachment" | "readAttachment" | "retryAfterMs";

export interface MessengerHostDeps extends Pick<MessengerBridgeDeps, FromServer> {
  dataDir: string;
  key: SavedSecretsKey;
  bot(botId: string): { id: string; name: string; moved?: boolean } | null;
  noteSent(botId: string, text: string, platform: MessengerPlatform): void;
  threadsToResume(botIds: readonly string[]): string[];
  onStoreChange(listener: (change: { type: string; botId?: string; threadId?: string }) => void): () => void;
  /** Why this conversation may not manage the bot's chat apps (a guest's, an automation's), or null. */
  toolRefusal?(botId: string, threadId: string): string | null;
  /** Why this conversation may not message the bot's owner on a chat app (a guest's), or null; an automation's may. */
  sendRefusal?(botId: string, threadId: string): string | null;
  env?: NodeJS.ProcessEnv;
  telegramApi?: TelegramApi;
  discordApi?: DiscordApi;
  WebSocket?: typeof WebSocket;
  log?: (line: string) => void;
}

export class MessengerError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.name = "MessengerError"; this.status = status; }
}

type Runner = { stop(): unknown };
type Runtime = { state: MessengerStatus["state"]; error?: string };

const pairCode = () => Array.from(randomBytes(8), (byte) => PAIR_ALPHABET[byte % PAIR_ALPHABET.length]).join("");
const runKey = (botId: string, platform: MessengerPlatform) => `${platform}:${botId}`;

function platformError(platform: MessengerPlatform, error: unknown): MessengerError {
  if (error instanceof MessengerError) return error;
  if (error instanceof MessengerSecretsUnavailable) return new MessengerError(503, error.message);
  const label = MESSENGER_LABELS[platform];
  const code = error instanceof TelegramError || error instanceof DiscordError ? error.code : -1;
  if (code === 401 || code === 404) return new MessengerError(422, `${label} didn't accept that token. Copy it again and paste the whole thing.`);
  if (code === 0) return new MessengerError(502, `${label} couldn't be reached. Try again in a moment.`);
  if (code === 429) return new MessengerError(429, `${label} is busy. Try again in a minute.`);
  if ((code === 400 || code === 422) && error instanceof Error) return new MessengerError(422, error.message);
  return new MessengerError(502, `${label} refused that. Try again in a moment.`);
}

const named = ({ id, name }: { id: string; name?: string }) => ({ id, ...(name ? { name } : {}) });
const plainName = (name: string) => name.trim().replace(/^[@#]/, "").toLowerCase();
const groupsIn = (link: MessengerLink) => link.allowed.filter((one) => one.kind === "chat");

/** Security: a chat app keeps its history, so no secret this app holds goes out to one. */
function hidingSecrets(transport: MessengerTransport): MessengerTransport {
  return {
    ...transport,
    sendText: (botId, chatId, text, options) => transport.sendText(botId, chatId, scrubHeldSecrets(text), options),
    sendFile: (botId, chatId, file) => transport.sendFile(botId, chatId, { ...file, name: scrubHeldSecrets(file.name) }),
    sendChoices: (botId, chatId, text, buttons) => transport.sendChoices(botId, chatId, scrubHeldSecrets(text), buttons.map((button) => ({ ...button, label: scrubHeldSecrets(button.label) }))),
    settleChoices: (botId, chatId, sentId, note, ack) => transport.settleChoices(botId, chatId, sentId, scrubHeldSecrets(note), ack && { ...ack, ...(ack.toast ? { toast: scrubHeldSecrets(ack.toast) } : {}) }),
  };
}

export function createMessengerHost(deps: MessengerHostDeps) {
  const log = deps.log ?? ((line: string) => console.warn(`Chat apps: ${line}`));
  const env = deps.env ?? process.env;
  const telegram = deps.telegramApi ?? createTelegramApi({ env });
  const discord = deps.discordApi ?? createDiscordApi({ env });
  const secrets = new MessengerSecretStore({ dataDir: deps.dataDir, key: deps.key });
  const state = new MessengerState(deps.dataDir);
  const runners = new Map<string, Runner>();
  const runtime = new Map<string, Runtime>();
  const channelNames = new Map<string, string>();
  const ownerChats = new Map<string, string>();
  const ready = () => secrets.ready() && state.ready();
  const link = (botId: string, platform: MessengerPlatform): MessengerLink | null => (ready() ? secrets.link(botId, platform) : null);
  const token = (platform: MessengerPlatform) => (botId: string) => link(botId, platform)?.token ?? null;
  const transports: Record<MessengerPlatform, MessengerTransport> = {
    telegram: hidingSecrets(createTelegramTransport(telegram, token("telegram"))),
    discord: hidingSecrets(createDiscordTransport(discord, token("discord"))),
  };

  const bridge = createMessengerBridge({
    ...deps, state, log, transport: (platform) => transports[platform], link, ownerChat, onChange: deps.onStoreChange,
    botOf: (threadId) => { const id = deps.botOf(threadId); return id && !deps.bot(id)?.moved ? id : undefined; },
    claim: (botId, platform, owner) => { secrets.patch(botId, platform, { owner: { id: owner.id, kind: "person", name: owner.name }, pairCode: undefined, pairMisses: undefined }); },
    pairMiss: (botId, platform) => {
      const one = link(botId, platform);
      if (!one?.pairCode) return;
      const misses = (one.pairMisses ?? 0) + 1;
      secrets.patch(botId, platform, misses >= MAX_PAIR_MISSES ? { pairCode: undefined, pairMisses: undefined } : { pairMisses: misses });
    },
  });

  const setRuntime = (botId: string, platform: MessengerPlatform, value: Runtime) => runtime.set(runKey(botId, platform), value);

  async function telegramUpdate(botId: string, update: Record<string, unknown>): Promise<void> {
    const one = link(botId, "telegram");
    if (!one) return;
    const read = readTelegramUpdate(update, {
      botId, account: one.account,
      file: async (fileId) => {
        const key = link(botId, "telegram")?.token;
        if (!key) throw new TelegramError(401, "No token.");
        const file = await telegram.call<{ file_path?: string }>(key, "getFile", { file_id: fileId });
        if (!file.file_path) throw new TelegramError(413, "Telegram keeps files over 20 MB from bots.");
        return telegram.download(key, file.file_path, 20 * 1024 * 1024);
      },
    });
    if (!read) return;
    if ("choice" in read) { await bridge.choose(read.choice); return; }
    if ("reaction" in read) { await bridge.react(read.reaction); return; }
    if ("added" in read) {
      const { chatId, title, byId } = read.added;
      if (groupsIn(one).some((entry) => entry.id === chatId)) return;
      if (one.owner?.id !== byId) { await bridge.holdGroupForOwner("telegram", botId, chatId, title); return; }
      state.knock({ botId, platform: "telegram", id: chatId, kind: "chat", name: title, at: Date.now() });
      allow(botId, "telegram", chatId);
      await transports.telegram.sendText(botId, chatId, `Hi. Mention @${one.account.username} or reply to me to talk to ${deps.bot(botId)?.name ?? "me"} here.`).catch(() => {});
      return;
    }
    await bridge.receive(read.message);
  }

  async function discordMessage(botId: string, data: Record<string, unknown>): Promise<void> {
    const one = link(botId, "discord");
    if (!one) return;
    const message = readDiscordMessage(data, { botId, account: one.account, download: (url) => discord.download(url, 20 * 1024 * 1024) });
    if (!message) return;
    if (message.chatKind === "group" && message.addressed) {
      const cached = channelNames.get(message.chatId);
      const name = cached ?? await discord.call<{ name?: string }>(one.token, "GET", `/channels/${encodeURIComponent(message.chatId)}`).then((channel) => channel.name ?? "", () => "");
      if (name) { channelNames.set(message.chatId, name); message.chatTitle = `#${name}`; }
    }
    await bridge.receive(message);
  }

  async function discordInteraction(botId: string, data: Record<string, unknown>): Promise<void> {
    const one = link(botId, "discord");
    const choice = one ? readDiscordInteraction(data, { botId }) : null;
    if (!one || !choice) return;
    await deferDiscordChoice(discord, one.token, choice.ack).catch(() => log("A Discord button press could not be acknowledged."));
    await bridge.choose(choice);
  }

  function stopRunner(botId: string, platform: MessengerPlatform): void {
    runners.get(runKey(botId, platform))?.stop();
    runners.delete(runKey(botId, platform));
  }

  async function offerTelegramCommands(token: string): Promise<void> {
    try {
      const current = await telegram.call<Array<{ command?: string }>>(token, "getMyCommands");
      const ours = new Set([...TELEGRAM_COMMANDS.map((one) => one.command), ...OUR_EARLIER_COMMANDS]);
      if (Array.isArray(current) && current.some((one) => !ours.has(String(one.command)))) return;
      if (Array.isArray(current) && current.length === TELEGRAM_COMMANDS.length && current.every((one) => TELEGRAM_COMMANDS.some((ours) => ours.command === one.command))) return;
      await telegram.call(token, "setMyCommands", { commands: TELEGRAM_COMMANDS });
    } catch {}
  }

  const away = new Set<string>();

  function leaveMoved(botId: string): void {
    for (const platform of MESSENGER_PLATFORMS) stopRunner(botId, platform);
    away.add(botId);
  }

  function resumeReturned(botId: string): void {
    if (!away.delete(botId)) return;
    for (const platform of MESSENGER_PLATFORMS) if (link(botId, platform)) void start(botId, platform).catch(() => {});
  }

  /** Telegram answers getUpdates with 409 while a webhook is set. */
  async function takeOverTelegram(token: string): Promise<void> {
    const info = await telegram.call<{ url?: string }>(token, "getWebhookInfo");
    if (info.url) await telegram.call(token, "deleteWebhook", { drop_pending_updates: false });
  }

  async function startTelegram(botId: string): Promise<void> {
    stopRunner(botId, "telegram");
    const one = link(botId, "telegram");
    if (!one) return;
    void offerTelegramCommands(one.token);
    try {
      const info = await telegram.call<{ url?: string }>(one.token, "getWebhookInfo");
      if (info.url) {
        setRuntime(botId, "telegram", { state: "error", error: "Another app receives this Telegram bot's messages. Connect it again here to take it over." });
        return;
      }
    } catch {}
    if (away.has(botId) || runners.has(runKey(botId, "telegram"))) return;
    const poller = createTelegramPoller({
      api: telegram, log,
      token: () => link(botId, "telegram")?.token ?? null,
      offset: () => state.offset(botId), setOffset: (offset) => state.setOffset(botId, offset),
      onUpdate: (update) => telegramUpdate(botId, update),
      onState: (value, error) => setRuntime(botId, "telegram", { state: value, ...(error ? { error } : {}) }),
      ...(env.TAKO_TELEGRAM_POLL_SECONDS ? { pollSeconds: Number(env.TAKO_TELEGRAM_POLL_SECONDS) } : {}),
    });
    runners.set(runKey(botId, "telegram"), poller);
    poller.start();
  }

  function startDiscord(botId: string): void {
    stopRunner(botId, "discord");
    if (!link(botId, "discord")) return;
    const gateway = createDiscordGateway({
      api: discord, log, ...(deps.WebSocket ? { WebSocket: deps.WebSocket } : {}),
      token: () => link(botId, "discord")?.token ?? null,
      onMessage: (data) => { void discordMessage(botId, data).catch(() => log("A Discord message could not be handled.")); },
      onInteraction: (data) => { void discordInteraction(botId, data).catch(() => log("A Discord button press could not be handled.")); },
      onReaction: (data) => { const one = link(botId, "discord"), reaction = one ? readDiscordReaction(data, { botId, account: one.account }) : null; if (reaction) void bridge.react(reaction); },
      onState: (value, error) => setRuntime(botId, "discord", { state: value, ...(error ? { error } : {}) }),
    });
    runners.set(runKey(botId, "discord"), gateway);
    gateway.start();
  }

  async function start(botId: string, platform: MessengerPlatform): Promise<void> {
    if (platform === "telegram") await startTelegram(botId);
    else startDiscord(botId);
  }

  function status(botId: string, platform: MessengerPlatform): MessengerStatus {
    const one = link(botId, platform);
    if (!one) return { platform, state: "not_connected", groups: [], waiting: [] };
    const run = runtime.get(runKey(botId, platform)) ?? { state: "connecting" as const };
    const handle = platform === "telegram" ? `@${one.account.username}` : one.account.name;
    const openUrl = platform === "telegram" ? `https://t.me/${one.account.username}` : discordInviteUrl(one.account.appId ?? one.account.id);
    const pairing = one.pairCode && !one.owner
      ? (platform === "telegram" ? { pairUrl: `https://t.me/${one.account.username}?start=${one.pairCode}`, pairCode: one.pairCode } : { pairCode: one.pairCode })
      : {};
    return {
      platform, state: run.state, handle, openUrl, ...pairing,
      ...(one.owner ? { owner: named(one.owner) } : {}), groups: groupsIn(one).map(named),
      waiting: state.knocks(botId, platform).map(({ id, name, at }) => ({ id, name, at })).sort((a, b) => b.at - a.at),
      ...(run.state === "error" && run.error ? { error: run.error } : {}),
    };
  }
  const statuses = (botId: string): MessengersStatus => ({ botId, platforms: MESSENGER_PLATFORMS.map((platform) => status(botId, platform)) });

  async function connect(botId: string, platform: MessengerPlatform, raw: string, carried: { allowed?: MessengerLink["allowed"] } = {}): Promise<MessengerStatus> {
    if (!deps.bot(botId)) throw new MessengerError(404, "No such bot.");
    const value = raw.trim();
    const shape = platform === "telegram" ? TELEGRAM_TOKEN : DISCORD_TOKEN;
    if (!shape.test(value)) {
      throw new MessengerError(400, platform === "telegram"
        ? "That isn't a Telegram bot token. BotFather gives one like 123456789:AA… when you create a bot with /newbot."
        : "That isn't a Discord bot token. Copy it from the Developer Portal, your app, Bot, Reset Token.");
    }
    if (!ready()) throw new MessengerSecretsUnavailable();
    let account;
    try { account = platform === "telegram" ? await telegramMe(telegram, value) : await discordMe(discord, value); }
    catch (error) { throw platformError(platform, error); }
    const linkElsewhere = () => {
      const found = secrets.links().find((one) => one.platform === platform && one.account.id === account.id && one.botId !== botId);
      const answersFor = found && deps.bot(found.botId);
      if (answersFor) throw new MessengerError(409, `That ${MESSENGER_LABELS[platform]} bot already answers for ${answersFor.name}. Disconnect it there first, or make a new one.`);
      return found;
    };
    linkElsewhere();
    if (platform === "telegram") {
      try { await takeOverTelegram(value); } catch (error) { throw platformError(platform, error); }
    }
    const taken = linkElsewhere();
    const old = link(botId, platform);
    const same = old?.account.id === account.id;
    // one person let in where the bot came from is its owner there: they need no pairing here
    const carriedPeople = (carried.allowed ?? []).filter((one) => one.kind === "person");
    const soleCarried = carriedPeople.length === 1 ? carriedPeople[0] : undefined;
    const allowed = [...(same ? groupsIn(old!) : []), ...(carried.allowed ?? []).filter((one) => one.kind === "chat")].filter((one, index, all) => all.findIndex((other) => other.id === one.id) === index).slice(0, 200);
    stopRunner(botId, platform);
    if (old && !same) bridge.forgetBot(botId, platform);
    if (taken) secrets.remove(taken.botId, platform);
    secrets.put({
      botId, platform, token: value, account, allowed, connectedAt: Date.now(),
      ...(same && old!.owner ? { owner: old!.owner } : soleCarried ? { owner: soleCarried } : { pairCode: pairCode() }),
    });
    setRuntime(botId, platform, { state: "connecting" });
    await start(botId, platform);
    return status(botId, platform);
  }

  function disconnect(botId: string, platform: MessengerPlatform): MessengerStatus {
    stopRunner(botId, platform);
    runtime.delete(runKey(botId, platform));
    bridge.forgetBot(botId, platform);
    secrets.remove(botId, platform);
    return status(botId, platform);
  }

  function allow(botId: string, platform: MessengerPlatform, who: string): MessengerStatus {
    const one = link(botId, platform);
    if (!one) throw new MessengerError(409, `This bot has no ${MESSENGER_LABELS[platform]} bot connected.`);
    const knocks = state.knocks(botId, platform), byId = knocks.find((entry) => entry.id === who.trim());
    const matches = byId ? [byId] : knocks.filter((entry) => plainName(entry.name) === plainName(who));
    if (matches.length > 1) throw new MessengerError(409, `${matches.length} groups called "${who}" are waiting, and anybody can name a group. Let one in by its id: ${matches.map((entry) => entry.id).join(" or ")}.`);
    const [waiting] = matches, id = waiting?.id ?? who.trim();
    if (!/^-?\d{1,24}$/.test(id)) throw new MessengerError(400, `No group called "${who}" is waiting. Mention the bot there once, then let the group in by name.`);
    if (!groupsIn(one).some((entry) => entry.id === id)) secrets.patch(botId, platform, { allowed: [...groupsIn(one), { id, kind: "chat", name: waiting?.name ?? id }] });
    state.forgetKnock(botId, platform, id);
    return status(botId, platform);
  }

  function disallow(botId: string, platform: MessengerPlatform, who: string): MessengerStatus {
    const one = link(botId, platform);
    if (!one) throw new MessengerError(409, `This bot has no ${MESSENGER_LABELS[platform]} bot connected.`);
    const is = (entry: { id: string; name?: string }) => entry.id === who.trim() || (entry.name !== undefined && plainName(entry.name) === plainName(who));
    if (one.owner && is(one.owner)) {
      secrets.patch(botId, platform, { owner: undefined, pairCode: pairCode() });
      bridge.forgetOwner(botId, platform);
    } else secrets.patch(botId, platform, { allowed: groupsIn(one).filter((entry) => !is(entry)) });
    return status(botId, platform);
  }

  const tokenBody = z.strictObject({ token: z.string().min(1).max(400) });
  const allowBody = z.strictObject({ id: z.string().min(1).max(200) });
  const ROUTE = /^\/api\/bots\/([\w-]{1,128})\/messengers(?:\/(telegram|discord)(?:\/allowed(?:\/([^/]{1,200}))?)?)?$/;

  const routes: RouteHandler = async ({ req, res, path, method, auth, json, readBody }) => {
    const match = ROUTE.exec(path);
    if (!match) return PASS;
    res.setHeader("cache-control", "no-store");
    if (!auth.scopes.includes("admin")) return json(res, 403, { error: "Only the owner or an admin can manage a bot's chat apps." });
    const botId = match[1]!, platform = match[2] as MessengerPlatform | undefined;
    if (!deps.bot(botId)) return json(res, 404, { error: "No such bot." });
    try {
      if (!platform) return method === "GET" ? json(res, 200, statuses(botId)) : json(res, 405, { error: "method not allowed" });
      const allowedPath = path.includes("/allowed");
      if (allowedPath) {
        if (match[3] !== undefined) {
          if (method !== "DELETE") return json(res, 405, { error: "method not allowed" });
          return json(res, 200, disallow(botId, platform, decodeURIComponent(match[3])));
        }
        if (method !== "POST") return json(res, 405, { error: "method not allowed" });
        const body = allowBody.safeParse(await readBody(req, 4096));
        if (!body.success) return json(res, 400, { error: "Send the group's id." });
        return json(res, 200, allow(botId, platform, body.data.id));
      }
      if (method === "GET") return json(res, 200, status(botId, platform));
      if (method === "DELETE") return json(res, 200, disconnect(botId, platform));
      if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
      const body = tokenBody.safeParse(await readBody(req, 4096));
      if (!body.success) return json(res, 400, { error: "Paste the bot token." });
      return json(res, 200, await connect(botId, platform, body.data.token));
    } catch (error) {
      const answer = platform ? platformError(platform, error) : new MessengerError(500, "Something went wrong.");
      return json(res, answer.status, { error: answer.message });
    }
  };

  const toolBody = z.strictObject({
    action: z.enum(["status", "connect", "allow", "remove_access", "disconnect", "send"]),
    platform: z.string().optional(),
    token: z.string().max(400).optional(),
    who: z.string().max(200).optional(),
    text: z.string().max(4000).optional(),
  });

  /** The owner's own direct chat with this chat-app bot. */
  async function ownerChat(botId: string, platform: MessengerPlatform): Promise<string> {
    const one = link(botId, platform);
    if (!one?.owner) throw new MessengerError(409, "Nobody has claimed this bot yet.");
    if (platform === "telegram") return one.owner.id;
    const key = `${one.account.id}:${one.owner.id}`, known = ownerChats.get(key);
    if (known) return known;
    const channel = await discord.call<{ id?: string }>(one.token, "POST", "/users/@me/channels", { recipient_id: one.owner.id });
    if (!channel?.id) throw new DiscordError(502, "Discord did not open a direct message with the owner.");
    ownerChats.set(key, channel.id);
    return channel.id;
  }

  async function sendToOwner(ctx: { res: ServerResponse; json: typeof sendJson; botId: string; threadId: string }, platform: string | undefined, text: string | undefined): Promise<void> {
    const refused = deps.sendRefusal?.(ctx.botId, ctx.threadId);
    if (refused) return ctx.json(ctx.res, 403, { error: refused });
    if (!isMessengerPlatform(platform)) return ctx.json(ctx.res, 400, { error: "platform is telegram or discord." });
    if (lastWroteFrom(deps.messages(ctx.threadId)) === platform) return ctx.json(ctx.res, 409, { error: "They wrote here from there: just answer, and it reaches them." });
    if (!text?.trim()) return ctx.json(ctx.res, 400, { error: "send needs text: the message for the person." });
    const label = MESSENGER_LABELS[platform];
    const one = link(ctx.botId, platform);
    if (!one) return ctx.json(ctx.res, 409, { error: `No ${label} bot is connected. Ask the person for its token, then connect it.` });
    if (!one.owner) return ctx.json(ctx.res, 409, { error: `Not sent: the person has not claimed the ${label} bot yet, so it has no chat with them. ${describe(ctx.botId)}` });
    try {
      const chatId = await ownerChat(ctx.botId, platform);
      for (const piece of splitMessage(text, transports[platform].maxText)) await transports[platform].sendText(ctx.botId, chatId, piece);
      deps.noteSent(ctx.botId, text.trim(), platform);
    } catch (error) {
      const answer = platformError(platform, error);
      return ctx.json(ctx.res, answer.status, { error: `Not sent: ${answer.message}` });
    }
    return ctx.json(ctx.res, 200, { text: `Sent to ${one.owner.name ?? "the person"} on ${label}.` });
  }

  /** The newest token of the platform's shape in the person's own lines of this conversation. */
  function pastedToken(threadId: string, platform: MessengerPlatform): string | null {
    const shape = new RegExp(`(?<![\\w:.-])(${(platform === "telegram" ? TELEGRAM_TOKEN : DISCORD_TOKEN).source.slice(1, -1)})(?![\\w.-])`, "g");
    for (const message of [...deps.messages(threadId)].reverse()) {
      if (message.role !== "user" || typeof message.text !== "string") continue;
      const found = [...message.text.matchAll(shape)].at(-1)?.[1];
      if (found) return found;
    }
    return null;
  }

  function describe(botId: string): string {
    return statuses(botId).platforms.map((one) => {
      const label = MESSENGER_LABELS[one.platform];
      if (one.state === "not_connected") return `${label}: not connected.`;
      const lines = [`${label}: ${one.handle}, ${one.state === "error" ? `not working: ${one.error}` : one.state === "online" ? "working" : "starting"}.`];
      if (one.pairUrl) lines.push(`Not claimed yet. Give the person this link to open on the phone or computer they use ${label} on: ${one.pairUrl}`);
      else if (one.pairCode) lines.push(`Not claimed yet. The person sends this code to the bot in a direct message on ${label}: ${one.pairCode}. Add it to a server with ${one.openUrl}`);
      else if (one.owner) lines.push(`Owner: ${one.owner.name ?? "someone"}. Open: ${one.openUrl}`);
      else lines.push("Not claimed, and its code stopped working after too many wrong tries. Connect it again with its token for a new one.");
      if (one.groups.length) lines.push(`Groups let in: ${one.groups.map((entry) => `${entry.name ?? entry.id} (${entry.id})`).join("; ")}.`);
      if (one.waiting.length) lines.push(`Groups waiting for the person's yes: ${one.waiting.map((entry) => `${entry.name} (${entry.id})`).join("; ")}.`);
      return lines.join("\n");
    }).join("\n\n");
  }

  async function internal(ctx: { method: string; path: string; res: ServerResponse; json: typeof sendJson; botId: string; threadId: string; readBody(): Promise<unknown> }): Promise<typeof PASS | void> {
    if (ctx.path !== MESSENGER_TOOL_PATH) return PASS;
    if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
    const parsed = toolBody.safeParse(await ctx.readBody());
    if (!parsed.success) return ctx.json(ctx.res, 400, { error: "Use chat_app_bots with action and the fields it lists." });
    const { action, platform, token: raw, who, text } = parsed.data;
    if (action === "status") return ctx.json(ctx.res, 200, { text: describe(ctx.botId) });
    if (action === "send") return sendToOwner(ctx, platform, text);
    const refused = deps.toolRefusal?.(ctx.botId, ctx.threadId);
    if (refused) return ctx.json(ctx.res, 403, { error: refused });
    if (!isMessengerPlatform(platform)) return ctx.json(ctx.res, 400, { error: "platform is telegram or discord." });
    try {
      if (action === "connect") {
        const pasted = raw ?? pastedToken(ctx.threadId, platform);
        if (!pasted) return ctx.json(ctx.res, 400, { error: `No ${MESSENGER_LABELS[platform]} bot token is in the person's messages here. Ask them to paste it.` });
        await connect(ctx.botId, platform, pasted);
        return ctx.json(ctx.res, 200, { text: `Connected. Never repeat the token. ${describe(ctx.botId)}` });
      }
      if (action === "disconnect") { disconnect(ctx.botId, platform); return ctx.json(ctx.res, 200, { text: `Disconnected from ${MESSENGER_LABELS[platform]}.` }); }
      if (!who) return ctx.json(ctx.res, 400, { error: `${action} needs who: a group's name from status, or its id.` });
      if (action === "allow") allow(ctx.botId, platform, who);
      else disallow(ctx.botId, platform, who);
      return ctx.json(ctx.res, 200, { text: describe(ctx.botId) });
    } catch (error) {
      const answer = platformError(platform, error);
      return ctx.json(ctx.res, answer.status, { error: answer.message });
    }
  }

  let stopWatching: (() => void) | null = null;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let stopReadyWait: (() => void) | null = null;
  function begin(): void {
    if (!ready()) {
      if (deps.key.onReady && !secrets.hasKey()) {
        if (!stopReadyWait) {
          stopReadyWait = deps.key.onReady(() => {
            stopReadyWait = null;
            if (stopWatching && secrets.hasKey()) begin();
          });
        }
        return;
      }
      readyTimer = setTimeout(begin, 2_000);
      readyTimer.unref();
      return;
    }
    readyTimer = null;
    stopReadyWait?.();
    stopReadyWait = null;
    for (const one of secrets.links()) {
      const bot = deps.bot(one.botId);
      if (bot?.moved) leaveMoved(one.botId);
      else if (bot) void start(one.botId, one.platform).catch(() => {});
    }
    bridge.resume(deps.threadsToResume(secrets.links().map((one) => one.botId)));
  }

  return {
    routes,
    internal,
    isEarlierThread: (threadId: string) => state.ready() && state.isEarlierThread(threadId),
    connect,
    allow,
    disconnect,
    status: statuses,
    scrub(text: string): string {
      if (!text || !secrets.ready()) return text;
      let out = text;
      for (const value of secrets.secretValues()) if (value.length >= 12 && out.includes(value)) out = out.replaceAll(value, HELD_SECRET_MASK);
      return out;
    },
    answersIn(threadId: string): boolean {
      if (deps.groupOf(threadId)) return true;
      const botId = deps.botOf(threadId), platform = lastWroteFrom(deps.messages(threadId));
      return Boolean(botId && platform && link(botId, platform)?.owner);
    },
    connected: (botId: string): MessengerPlatform[] => MESSENGER_PLATFORMS.filter((platform) => link(botId, platform)),
    start(): void {
      if (stopWatching) return;
      stopWatching = deps.onStoreChange((change) => {
        if (change.type === "thread.deleted" && change.threadId && state.ready()) bridge.forgetThread(change.threadId);
        if (change.type === "bot.left" && change.botId) leaveMoved(change.botId);
        if (change.type === "bot.deleted" && change.botId) {
          for (const platform of MESSENGER_PLATFORMS) if (link(change.botId, platform)) disconnect(change.botId, platform);
        }
        if (change.type === "bot" && change.botId) {
          if (deps.bot(change.botId)?.moved) leaveMoved(change.botId);
          else resumeReturned(change.botId);
        }
      });
      begin();
    },
    async stop(): Promise<void> {
      if (readyTimer) clearTimeout(readyTimer);
      stopReadyWait?.();
      stopReadyWait = null;
      stopWatching?.();
      stopWatching = null;
      await Promise.all([...runners.values()].map((runner) => runner.stop()));
      runners.clear();
      await bridge.stop();
    },
  };
}
export type MessengerHost = ReturnType<typeof createMessengerHost>;
