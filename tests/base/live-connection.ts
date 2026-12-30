import { withinTimeLeft } from "./time-left.ts";

const LAST_SEEN = 15, LINE_LENGTH = 240;

export interface Event { id?: string; data: string }

export async function* eventsOn(pieces: ReadableStream<string>): AsyncGenerator<Event[]> {
  let unread = "";
  for await (const piece of pieces) {
    const events = (unread + piece).split("\n\n");
    unread = events.pop()!;
    const word = (event: string, name: string) => event.split("\n").find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
    yield events.flatMap((event) => {
      const id = word(event, "id"), data = word(event, "data");
      return data === undefined ? [] : [{ data, ...(id ? { id } : {}) }];
    });
  }
}

export class LiveConnection {
  readonly lastSeen: string[] = [];
  everythingSeen = "";
  isOpen = false;
  #next = Promise.withResolvers<void>();
  #closed = new AbortController();
  #lastId = "";

  async open(url: string, signIn: Record<string, string> = {}): Promise<void> {
    this.#closed = new AbortController();
    const response = await fetch(`${url}/api/events`, { headers: { ...signIn, accept: "text/event-stream", "last-event-id": this.#lastId }, signal: this.#closed.signal });
    if (!response.ok) throw new Error(`the live connection was refused: ${response.status}`);
    this.isOpen = true;
    const helloCame = this.#next.promise;
    void this.#read(response.body!.pipeThrough(new TextDecoderStream())).catch(() => {}).finally(() => { this.isOpen = false; });
    await withinTimeLeft("the live connection says hello", helloCame);
  }

  close(): void {
    this.#closed.abort();
  }

  async shows(words: string): Promise<void> {
    await this.until(`the live connection shows "${words}"`, async () => this.everythingSeen.includes(words));
  }

  async until<Seen>(happens: string, look: () => Promise<Seen | undefined | false>, looksAgainAfterMs?: number): Promise<Seen> {
    for (;;) {
      const nextNews = this.#next.promise;
      const seen = await look();
      if (seen) return seen;
      await withinTimeLeft(happens, looksAgainAfterMs ? Promise.race([nextNews, new Promise<void>((resolve) => { setTimeout(resolve, looksAgainAfterMs); })]) : nextNews);
    }
  }

  async #read(pieces: ReadableStream<string>): Promise<void> {
    for await (const events of eventsOn(pieces)) {
      this.#lastId = events.findLast(({ id }) => id)?.id ?? this.#lastId;
      const news = events.map(({ data }) => data);
      if (news.length === 0) continue;
      this.everythingSeen += news.join("\n");
      this.lastSeen.push(...news.map((line) => line.slice(0, LINE_LENGTH)));
      this.lastSeen.splice(0, this.lastSeen.length - LAST_SEEN);
      this.#next.resolve();
      this.#next = Promise.withResolvers();
    }
  }
}
