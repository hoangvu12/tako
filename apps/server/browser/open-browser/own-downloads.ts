import type { BrowserEvent } from "./bot-connection.ts";

const UNCLAIMED_MS = 10_000;

/** The browser reports every download, the person's too: a bot hears only of those its own pages began. */
export class OwnDownloads {
  readonly #tellBot: (event: BrowserEvent) => void;
  readonly #begunByPage: string[] = [];
  readonly #unclaimed = new Map<string, BrowserEvent[]>();
  readonly #own = new Set<string>();

  constructor(tellBot: (event: BrowserEvent) => void) {
    this.#tellBot = tellBot;
  }

  pageBegan(url: string): void {
    this.#begunByPage.push(url);
    this.#claim();
  }

  browserReported(event: BrowserEvent): void {
    const guid = String(event.params.guid);
    if (this.#own.has(guid)) return this.#tellBot(event);
    if (event.method !== "Browser.downloadWillBegin") return void this.#unclaimed.get(guid)?.push(event);
    this.#unclaimed.set(guid, [event]);
    setTimeout(() => this.#unclaimed.delete(guid), UNCLAIMED_MS).unref();
    this.#claim();
  }

  #claim(): void {
    for (const [guid, events] of this.#unclaimed) {
      const { url, startUrl } = events[0]!.params;
      const at = this.#begunByPage.findIndex((begun) => begun === url || begun === startUrl);
      if (at < 0) continue;
      this.#begunByPage.splice(at, 1);
      this.#unclaimed.delete(guid);
      this.#own.add(guid);
      events.forEach(this.#tellBot);
    }
  }
}
