import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";

const SAVED_LENGTH = 64;

export class Clock {
  readonly #file: string;

  constructor(dataDir: string) {
    this.#file = join(dataDir, "moved-clock.json");
  }

  now(): number {
    return Date.now() + (existsSync(this.#file) ? this.#saved().ahead : 0);
  }

  isSetTo(at: number): void {
    const line = `${JSON.stringify({ port: 0, ahead: at - Date.now() }).padEnd(SAVED_LENGTH)}\n`;
    writeFileSync(this.#file, line + line);
  }

  async goesOnTo(until: number, { mayCallsStayOpen = false, mayTakoRestart = false } = {}): Promise<void> {
    const door = connect({ port: this.#saved().port, host: "127.0.0.1", allowHalfOpen: true });
    door.end(JSON.stringify({ until, mayCallsStayOpen }));
    const said = await text(door).catch((error: Error) => { if (mayTakoRestart) return ""; throw error; });
    if (!said && mayTakoRestart) return;
    const answer = JSON.parse(said) as { reached?: number; failed?: string };
    if (answer.reached === undefined || answer.reached < until) throw new Error(`the clock did not go on to ${new Date(until).toISOString()}: ${answer.failed}`);
  }

  #saved(): { port: number; ahead: number } {
    for (;;) {
      const [line, sameLine] = readFileSync(this.#file, "utf8").split("\n");
      if (line && line === sameLine) return JSON.parse(line);
    }
  }
}
