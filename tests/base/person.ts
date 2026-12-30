import type { Page } from "playwright-core";
import type { OptionCardData, WireBot, WireMessage } from "../../packages/shared/wire.ts";
import type { LiveConnection } from "./live-connection.ts";
import type { PretendService } from "./pretend-service.ts";
import type { Answers, PretendAi } from "./pretend-ai.ts";

const NEWEST_WELCOME = 1_000;

export interface Every { day: string; timeZone: string }
interface Routine { id: string; name: string }
interface Run { routineName: string; status: string }
interface Wait { id: string; label: string }
export interface SignIn { authorization: string }

export class Person {
  readonly #url: string;
  readonly #live: LiveConnection;
  readonly #ai: PretendAi;
  readonly #signIn: SignIn;
  readonly #webAi: string;

  constructor(url: string, live: LiveConnection, ai: PretendAi, signIn: SignIn, webAi: string) {
    this.#url = url;
    this.#live = live;
    this.#ai = ai;
    this.#signIn = signIn;
    this.#webAi = webAi;
  }

  async makesBot(name: string, answers: Answers, ai: "web" | "program" = "web"): Promise<WireBot> {
    const modelSelection = { instanceId: ai === "web" ? this.#webAi : "claude", model: this.#ai.learns(answers) };
    return (await this.asks<{ bot: WireBot }>("POST", "/api/bots", { name, modelSelection })).bot;
  }

  async opensTheApp(): Promise<Page> {
    await this.asks("PUT", "/api/config", { onboarding: { completedAt: new Date().toISOString(), version: NEWEST_WELCOME } });
    const { code } = await this.asks<{ code: string }>("POST", "/api/auth/pairing", { scopes: ["admin", "client"] });
    const { openWindow } = await import("./window.ts");
    const app = await openWindow(`${this.#url}/pair#code=${code}`);
    await app.getByRole("button", { name: "Connect" }).click();
    return app;
  }

  async looksAtTheAppAgain(): Promise<void> {
    await this.asks("GET", "/api/boot");
  }

  async adds(service: PretendService): Promise<void> {
    await this.asks("POST", "/api/mcp/servers", { name: service.name, type: "http", url: await service.opens() });
    await this.asks("PATCH", `/api/mcp/servers/${service.name}`, { enabled: true });
  }

  async writes(bot: WireBot, text: string): Promise<void> {
    await this.#live.until(`${bot.name} is free`, async () => (await this.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.find(({ id, busy }) => id === bot.id && !busy));
    await this.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text });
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

  async isAskedOnACard(bot: WireBot): Promise<OptionCardData> {
    return await this.#live.until(`${bot.name} asks on a card`, async () => (await this.chatWith(bot)).find(({ card }) => card && !card.answered)?.card);
  }

  async saysYes(bot: WireBot, { requestId }: OptionCardData): Promise<void> {
    await this.asks("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow" });
  }

  async makesRoutine(bot: WireBot, name: string, prompt: string, { day, timeZone }: Every): Promise<void> {
    const [hour, minute] = day.split(":").map(Number);
    await this.asks("POST", "/api/routines", { botId: bot.id, name, prompt, schedule: { type: "cron", expression: `${minute} ${hour} * * *`, timeZone } });
  }

  async pausesRoutine(name: string): Promise<void> {
    await this.asks("PATCH", await this.#addressOfRoutine(name), { enabled: false });
  }

  async deletesRoutine(name: string): Promise<void> {
    await this.asks("DELETE", await this.#addressOfRoutine(name));
  }

  async runsOf(name: string): Promise<string[]> {
    const { runs } = await this.asks<{ runs: Run[] }>("GET", "/api/routines");
    return runs.filter((run) => run.routineName === name).map(({ status }) => status);
  }

  async cancelsWait(label: string): Promise<void> {
    const { waits } = await this.asks<{ waits: Wait[] }>("GET", "/api/waits");
    await this.asks("POST", `/api/waits/${waits.find((wait) => wait.label === label)!.id}/cancel`);
  }

  async #addressOfRoutine(name: string): Promise<string> {
    const { routines } = await this.asks<{ routines: Routine[] }>("GET", "/api/routines");
    return `/api/routines/${routines.find((routine) => routine.name === name)!.id}`;
  }

  async asks<Answer>(method: string, address: string, body?: unknown): Promise<Answer> {
    const response = await fetch(this.#url + address, {
      method,
      headers: { ...this.#signIn, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = await response.text();
    if (!response.ok) throw new Error(`${method} ${address} was answered with ${response.status}: ${answer}`);
    return JSON.parse(answer) as Answer;
  }
}
