import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll } from "vite-plus/test";
import { WebSocketServer } from "ws";

export class PretendVoiceService {
  linesTaken = 0;
  readonly #door = createServer((_request, response) => { response.end("{}"); });
  readonly #lines = new WebSocketServer({ server: this.#door }).on("connection", (line) => {
    this.linesTaken += 1;
    line.on("message", (words, isSound) => {
      if (!isSound && (JSON.parse((words as Buffer).toString()) as { type: string }).type === "Settings") line.send(JSON.stringify({ type: "SettingsApplied" }));
    });
    line.send(JSON.stringify({ type: "Welcome", request_id: "pretend" }));
  });

  get linesOpen(): number {
    return this.#lines.clients.size;
  }

  async opens(): Promise<Record<string, string>> {
    await new Promise<void>((resolve) => this.#door.listen(0, "127.0.0.1", resolve));
    afterAll(() => {
      for (const line of this.#lines.clients) line.terminate();
      this.#door.close();
    });
    const address = `127.0.0.1:${(this.#door.address() as AddressInfo).port}`;
    return { TAKO_DEEPGRAM_AGENT_URL: `ws://${address}`, TAKO_DEEPGRAM_API: `http://${address}` };
  }
}
