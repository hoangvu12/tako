import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";

export class Clock {
  readonly #file: string;

  constructor(dataDir: string) {
    this.#file = join(dataDir, "moved-clock.json");
  }

  now(): number {
    return Date.now() + (existsSync(this.#file) ? this.#saved().ahead : 0);
  }

  async goesOnTo(until: number): Promise<void> {
    const door = connect({ port: this.#saved().port, host: "127.0.0.1", allowHalfOpen: true });
    door.end(JSON.stringify({ until }));
    const answer = JSON.parse(await text(door)) as { reached?: number; failed?: string };
    if (answer.reached === undefined || answer.reached < until) throw new Error(`the clock did not go on to ${new Date(until).toISOString()}: ${answer.failed}`);
  }

  #saved(): { port: number; ahead: number } {
    for (;;) {
      const [line, sameLine] = readFileSync(this.#file, "utf8").split("\n");
      if (line && line === sameLine) return JSON.parse(line);
    }
  }
}
