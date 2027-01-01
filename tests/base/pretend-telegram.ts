import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { afterAll } from "vite-plus/test";
import { comesTrue } from "./time-left.ts";
import { complain, onRedTell } from "./witness.ts";

interface Params { offset?: number; timeout?: number; chat_id?: string; text?: string; reply_markup?: { inline_keyboard?: { text: string; callback_data: string }[][] } }
interface Written { to: number; id: number; text: string; buttons: { text: string; callback_data: string }[] }
export interface Somebody { id: number; first_name: string }
export interface Group { id: number; title: string }

const NEWS_COMES_WITHIN_MS = 1_000;

export class PretendTelegram {
  readonly key: string;
  readonly written: Written[] = [];
  readonly #itself: { id: number; username: string; first_name: string };
  readonly #news: { update_id: number }[] = [];
  readonly #waiting = new Set<() => void>();
  #isCut = false;
  #triedInVain = false;
  #lastId = 100;
  #lastNews = 0;
  readonly #server = createServer((request, reply) => void (async () => {
    if (this.#isCut) {
      this.#triedInVain ||= request.url!.endsWith("/sendMessage");
      return void request.socket.destroy();
    }
    const [, key, method] = /^\/bot([^/]+)\/(\w+)$/.exec(request.url!)!;
    if (key !== this.key) return void reply.writeHead(401).end(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }));
    const params = await json(request) as Params;
    if (method === "getUpdates") await this.#waitsForNews(params, reply);
    if (!reply.destroyed) reply.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result: this.#answerTo(method!, params) }));
  })().catch((error: Error) => complain(new Error(`the pretend Telegram refused: ${error.message}`))));

  constructor(botNumber: number) {
    this.key = `${botNumber}:AAH${"x".repeat(32)}`;
    this.#itself = { id: botNumber, username: `pretend_${botNumber}_bot`, first_name: "Pretend" };
    onRedTell(() => `The pretend Telegram got: ${JSON.stringify(this.written)}`);
    afterAll(() => {
      this.#server.closeAllConnections();
      this.#server.close();
    });
  }

  async opens(): Promise<Record<string, string>> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    return { TAKO_TELEGRAM_API_URL: `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`, TAKO_TELEGRAM_POLL_SECONDS: "1" };
  }

  readBy({ id }: Somebody | Group): string[] {
    return this.written.filter(({ to }) => to === id).map(({ text }) => text);
  }

  async shows(reader: Somebody | Group, text: string, times = 1): Promise<void> {
    await comesTrue(`Telegram shows "${text}"`, () => this.readBy(reader).filter((one) => one.includes(text)).length >= times);
  }

  writes(from: Somebody, text: string): void {
    this.#message(from, { id: from.id, type: "private", first_name: from.first_name }, text, /^\/\w+/.exec(text)?.[0]);
  }

  writesToTheBotIn({ id, title }: Group, from: Somebody, text: string): void {
    const name = `@${this.#itself.username}`;
    this.#message(from, { id, type: "supergroup", title }, `${name} ${text}`, name);
  }

  takesTheBotInto({ id, title }: Group, by: Somebody): void {
    const user = { ...this.#itself, is_bot: true };
    this.#hasNews({ my_chat_member: { chat: { id, type: "supergroup", title }, from: by, date: 0, old_chat_member: { status: "left", user }, new_chat_member: { status: "member", user } } });
  }

  async presses(from: Somebody, button: string, under: string): Promise<void> {
    const message = await comesTrue(`Telegram shows the button ${button} under "${under}"`, () => this.written.findLast(({ to, text, buttons }) => to === from.id && text.includes(under) && buttons.some((one) => one.text === button)));
    const data = message.buttons.find(({ text }) => text === button)!.callback_data;
    this.#hasNews({ callback_query: { id: `press-${++this.#lastId}`, from: { ...from, is_bot: false }, message: { message_id: message.id, chat: { id: from.id, type: "private" } }, data } });
  }

  async isSentAMessageInVain(): Promise<void> {
    await comesTrue("Tako tries to send a message while the line to Telegram is cut", () => this.#triedInVain);
  }

  isCut(): void {
    this.#isCut = true;
    this.#triedInVain = false;
    this.#server.closeAllConnections();
  }

  isMended(): void {
    this.#isCut = false;
  }

  #message(from: Somebody, chat: object, text: string, opening: string | undefined): void {
    const entities = opening ? [{ type: opening.startsWith("/") ? "bot_command" : "mention", offset: 0, length: opening.length }] : [];
    this.#hasNews({ message: { message_id: ++this.#lastId, date: Math.floor(Date.now() / 1000), from: { ...from, is_bot: false }, chat, text, entities } });
  }

  #hasNews(news: object): void {
    this.#news.push({ update_id: ++this.#lastNews, ...news });
    for (const wakes of this.#waiting) wakes();
  }

  #newsFrom(offset = 0): { update_id: number }[] {
    while (this.#news[0] && this.#news[0].update_id < offset) this.#news.shift();
    return this.#news;
  }

  async #waitsForNews({ offset, timeout }: Params, reply: ServerResponse): Promise<void> {
    if (!timeout || this.#newsFrom(offset).length > 0) return;
    await new Promise<void>((resolve) => {
      const wakes = () => {
        clearTimeout(latest);
        this.#waiting.delete(wakes);
        resolve();
      };
      const latest = setTimeout(wakes, NEWS_COMES_WITHIN_MS);
      reply.on("close", wakes);
      this.#waiting.add(wakes);
    });
  }

  #answerTo(method: string, { offset, chat_id, text, reply_markup }: Params): unknown {
    if (method === "getMe") return { ...this.#itself, is_bot: true };
    if (method === "getUpdates") return this.#newsFrom(offset);
    if (method === "getWebhookInfo") return { url: "" };
    if (method === "getMyCommands") return [];
    if (method !== "sendMessage") return true;
    const message = { to: Number(chat_id), id: ++this.#lastId, text: text!, buttons: reply_markup?.inline_keyboard?.flat() ?? [] };
    this.written.push(message);
    return { message_id: message.id, chat: { id: chat_id }, text };
  }
}
