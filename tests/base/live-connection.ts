import { withinTimeLeft } from "./time-left.ts";

const LAST_SEEN = 15, LINE_LENGTH = 240;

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

  async until<Seen>(happens: string, look: () => Promise<Seen | undefined | false>): Promise<Seen> {
    for (;;) {
      const nextNews = this.#next.promise;
      const seen = await look();
      if (seen) return seen;
      await withinTimeLeft(happens, nextNews);
    }
  }

  async #read(pieces: ReadableStream<string>): Promise<void> {
    let unread = "";
    for await (const piece of pieces) {
      const events = (unread + piece).split("\n\n");
      unread = events.pop()!;
      this.#lastId = events.flatMap((event) => event.split("\n")).findLast((line) => line.startsWith("id: "))?.slice("id: ".length) ?? this.#lastId;
      const news = events.flatMap((event) => event.split("\n")).filter((line) => line.startsWith("data: ")).map((line) => line.slice("data: ".length));
      if (news.length === 0) continue;
      this.everythingSeen += news.join("\n");
      this.lastSeen.push(...news.map((line) => line.slice(0, LINE_LENGTH)));
      this.lastSeen.splice(0, this.lastSeen.length - LAST_SEEN);
      this.#next.resolve();
      this.#next = Promise.withResolvers();
    }
  }
}
