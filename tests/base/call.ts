import { once } from "node:events";
import { onTestFinished } from "vite-plus/test";
import { WebSocket } from "ws";
import type { Person } from "./person.ts";
import { comesTrue, withinTimeLeft } from "./time-left.ts";

interface Shown { type: string; who?: "person" | "bot"; text?: string }

const PAGE_IS_CLOSED = 1001;

export class Call {
  readonly #id: string;
  readonly #person: Person;
  readonly #page: WebSocket;
  readonly #shown: Shown[] = [];
  #soundBytes = 0;

  private constructor(id: string, person: Person, page: WebSocket) {
    this.#id = id;
    this.#person = person;
    this.#page = page;
    page.on("message", (piece: Buffer, isSound) => {
      if (isSound) this.#soundBytes += piece.length;
      else this.#shown.push(JSON.parse(piece.toString()) as Shown);
    });
  }

  static async isOpenedOn(url: string, id: string, person: Person): Promise<Call> {
    const page = new WebSocket(`${url.replace("http", "ws")}/api/voice/call/${id}/sound`, { headers: person.signIn, origin: url });
    onTestFinished(() => page.terminate());
    await withinTimeLeft("the page of the call is open", once(page, "open"));
    return new Call(id, person, page);
  }

  async shows(who: "person" | "bot", words: string): Promise<void> {
    await comesTrue(`the page of the call shows "${words}"`, () => this.#shown.some((one) => one.type === "words" && one.who === who && one.text?.includes(words)));
  }

  get hasSounded(): boolean {
    return this.#soundBytes > 0;
  }

  async isHungUp(): Promise<void> {
    await this.#person.asks("POST", "/api/voice/call/end", { callId: this.#id });
  }

  losesItsPage(): void {
    this.#page.close(PAGE_IS_CLOSED);
  }

  losesItsConnection(): void {
    this.#page.pause();
  }
}
