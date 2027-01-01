import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { onTestFinished } from "vite-plus/test";

export class ProgramLeftRunning {
  begun = 0;
  readonly #running = new Set<Socket>();
  readonly #door = createServer((program) => {
    this.begun += 1;
    this.#running.add(program);
    program.on("error", () => {}).on("close", () => this.#running.delete(program)).resume();
  });

  get running(): number {
    return this.#running.size;
  }

  async command(): Promise<string> {
    const runsUntilTheTestEnds = `node -e '${await this.#untilTheTestEnds()}'`;
    return `${runsUntilTheTestEnds} & ${runsUntilTheTestEnds}`;
  }

  async commandThatDetachesItsHelper(): Promise<string> {
    const untilTheTestEnds = await this.#untilTheTestEnds();
    return `node -e 'require("child_process").spawn("node", ["-e", ${JSON.stringify(untilTheTestEnds)}], { detached: true, stdio: "ignore" }); ${untilTheTestEnds}'`;
  }

  async #untilTheTestEnds(): Promise<string> {
    this.#door.listen(0, "127.0.0.1");
    await once(this.#door, "listening");
    onTestFinished(() => {
      for (const program of this.#running) program.destroy();
      this.#door.close();
    });
    return `require("net").connect(${(this.#door.address() as AddressInfo).port}, "127.0.0.1").on("close", () => process.exit()).on("error", () => {}).resume()`;
  }
}
