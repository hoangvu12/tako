import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import type { LiveConnection } from "./live-connection.ts";
import type { Answers, PretendAi } from "./pretend-ai.ts";

interface Routine { id: string; name: string }
interface Wait { id: string; label: string }

export class Person {
  readonly #url: string;
  readonly #live: LiveConnection;
  readonly #ai: PretendAi;
  readonly #webAi: string;

  constructor(url: string, live: LiveConnection, ai: PretendAi, webAi: string) {
    this.#url = url;
    this.#live = live;
    this.#ai = ai;
    this.#webAi = webAi;
  }

  async makesBot(name: string, answers: Answers, ai: "web" | "program" = "web"): Promise<WireBot> {
    const modelSelection = { instanceId: ai === "web" ? this.#webAi : "claude", model: this.#ai.learns(answers) };
    return (await this.asks<{ bot: WireBot }>("POST", "/api/bots", { name, modelSelection })).bot;
  }

  async writes(bot: WireBot, text: string): Promise<void> {
    await this.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text });
  }

  async chatWith(bot: WireBot): Promise<WireMessage[]> {
    return (await this.asks<{ messages: WireMessage[] }>("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
  }

  async sees(bot: WireBot, text: string): Promise<WireMessage> {
    return await this.#live.until(`${bot.name} says "${text}"`, async () => (await this.chatWith(bot)).find((message) => message.role === "bot" && message.text === text));
  }

  async deletesRoutine(name: string): Promise<void> {
    const { routines } = await this.asks<{ routines: Routine[] }>("GET", "/api/routines");
    await this.asks("DELETE", `/api/routines/${routines.find((routine) => routine.name === name)!.id}`);
  }

  async cancelsWait(label: string): Promise<void> {
    const { waits } = await this.asks<{ waits: Wait[] }>("GET", "/api/waits");
    await this.asks("POST", `/api/waits/${waits.find((wait) => wait.label === label)!.id}/cancel`);
  }

  async asks<Answer>(method: string, address: string, body?: unknown): Promise<Answer> {
    const response = await fetch(this.#url + address, {
      method,
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const answer = await response.text();
    if (!response.ok) throw new Error(`${method} ${address} was answered with ${response.status}: ${answer}`);
    return JSON.parse(answer) as Answer;
  }
}
