import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { listChanged } from "../list-changes.ts";
import { MESSENGER_PLATFORMS, isMessengerPlatform, type MessengerPlatform } from "../../../packages/shared/messengers.ts";
import { readFileIfPresent, writeFileAtomic } from "../atomic.ts";

export const MESSENGER_STATE_FILE = "messenger-state.json";

const platform = z.enum(MESSENGER_PLATFORMS);
/** Security: `id` goes out in each button's callback, never the request id itself. */
const offerSchema = z.object({
  id: z.string(), botId: z.string(), platform, chatId: z.string(), threadId: z.string(), requestId: z.string(), cardMessageId: z.string(),
  labels: z.array(z.string()), sentId: z.string().optional(), at: z.number(), settled: z.boolean().optional(),
  revision: z.number().optional(),
});
const knockSchema = z.object({ botId: z.string(), platform, id: z.string(), kind: z.literal("chat"), name: z.string(), at: z.number() });
const schema = z.object({
  version: z.literal(1),
  conversations: z.record(z.string(), z.object({ botId: z.string(), threadId: z.string() })).default({}),
  /** Telegram getUpdates offset per bot. */
  offsets: z.record(z.string(), z.number()),
  knocks: z.array(knockSchema),
  offers: z.array(offerSchema).default([]),
  listening: z.array(z.string()).default([]),
});
export type MessengerKnock = z.infer<typeof knockSchema>;
export type MessengerOffer = z.infer<typeof offerSchema>;
type Data = z.infer<typeof schema>;

function currentRows(stored: Record<string, unknown>): Record<string, unknown> {
  const known = (value: unknown, keep: (one: { platform?: unknown; kind?: unknown }) => boolean) => (Array.isArray(value) ? value.filter((one) => isMessengerPlatform(one?.platform) && keep(one)) : value);
  return { ...stored, knocks: known(stored.knocks, (one) => one.kind === "chat"), offers: known(stored.offers, () => true) };
}

const MAX_LISTENING = 500;
const MAX_KNOCKS_PER_BOT = 20;
const MAX_OFFERS = 300;

export class MessengerState {
  private readonly path: string;
  private loaded: Data | null = null;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.path = join(dataDir, MESSENGER_STATE_FILE);
  }

  ready(): boolean {
    try { return Boolean(this.data); } catch { return false; }
  }

  private get data(): Data {
    return this.loaded ??= this.load();
  }

  private load(): Data {
    const empty: Data = { version: 1, conversations: {}, offsets: {}, knocks: [], offers: [], listening: [] };
    const text = readFileIfPresent(this.path)?.toString("utf8");
    if (text === undefined) return empty;
    try {
      return schema.parse(currentRows(JSON.parse(text)));
    } catch {
      renameSync(this.path, `${this.path}.unreadable-${Date.now()}`);
      console.warn("Chat apps: the saved state could not be read. Starting empty.");
      return empty;
    }
  }

  isEarlierThread(threadId: string): boolean {
    return Object.values(this.data.conversations).some((one) => one.threadId === threadId);
  }

  offset(botId: string): number {
    return this.data.offsets[botId] ?? 0;
  }

  setOffset(botId: string, offset: number): void {
    if (this.data.offsets[botId] === offset) return;
    this.data.offsets[botId] = offset;
    this.save();
  }

  knocks(botId: string, platformName: MessengerPlatform): MessengerKnock[] {
    return this.data.knocks.filter((one) => one.botId === botId && one.platform === platformName).map((one) => ({ ...one }));
  }

  knock(value: MessengerKnock): void {
    const rest = this.data.knocks.filter((one) => one.botId !== value.botId || one.platform !== value.platform || one.id !== value.id);
    const mine = rest.filter((one) => one.botId === value.botId && one.platform === value.platform);
    const dropped = mine.slice(0, Math.max(0, mine.length - MAX_KNOCKS_PER_BOT + 1));
    this.data.knocks = [...rest.filter((one) => !dropped.includes(one)), value];
    this.save();
  }

  forgetKnock(botId: string, platformName: MessengerPlatform, id: string): void {
    this.data.knocks = this.data.knocks.filter((one) => !(one.botId === botId && one.platform === platformName && one.id === id));
    this.save();
  }

  offers(): MessengerOffer[] {
    return this.data.offers.map((one) => ({ ...one, labels: [...one.labels] }));
  }

  addOffer(value: MessengerOffer): void {
    this.data.offers = [...this.data.offers, value].slice(-MAX_OFFERS);
    this.save();
  }

  settleOffer(id: string, revision?: number): void {
    this.data.offers = this.data.offers.map((one) => (one.id === id ? { ...one, settled: true, ...(revision !== undefined ? { revision } : {}) } : one));
    this.save();
  }

  removeOffers(botId: string, platformName: MessengerPlatform): void {
    this.data.offers = this.data.offers.filter((one) => one.botId !== botId || one.platform !== platformName);
    this.save();
  }

  listens(key: string): boolean {
    return this.data.listening.includes(key);
  }

  setListening(key: string, on: boolean): void {
    if (this.listens(key) === on) return;
    this.data.listening = on ? [...this.data.listening, key].slice(-MAX_LISTENING) : this.data.listening.filter((one) => one !== key);
    this.save();
  }

  removeThread(threadId: string): void {
    this.data.conversations = Object.fromEntries(Object.entries(this.data.conversations).filter(([, one]) => one.threadId !== threadId));
    this.data.offers = this.data.offers.filter((one) => one.threadId !== threadId);
    this.save();
  }

  removeBot(botId: string, platformName: MessengerPlatform): void {
    const mine = (one: { botId: string; platform: string }) => one.botId === botId && one.platform === platformName;
    this.data.knocks = this.data.knocks.filter((one) => !mine(one));
    this.data.offers = this.data.offers.filter((one) => !mine(one));
    this.data.listening = this.data.listening.filter((key) => !key.startsWith(`${platformName}:${botId}:`));
    if (platformName === "telegram") delete this.data.offsets[botId];
    this.save();
  }

  private save(): void {
    writeFileAtomic(this.path, JSON.stringify(this.data), { mode: 0o600 });
    listChanged("chat-apps");
  }
}
