import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll } from "vite-plus/test";
import { type WebSocket, WebSocketServer } from "ws";
import { comesTrue } from "./time-left.ts";
import { onRedTell } from "./witness.ts";

interface FromTako { type: string; id?: string; message?: string }

const BYTES_OF_A_SECOND = 48_000, A_MOMENT_S = 0.02, THE_SPEAKER_LAGS_MS = 350;

export class PretendVoiceService {
  linesTaken = 0;
  readonly aloud: string[] = [];
  readonly #handedOver = new Set<string>();
  #jobs = 0;
  #soundsForS = A_MOMENT_S;
  #soundsUntil = 0;
  readonly #door = createServer((_request, response) => { response.end("{}"); });
  readonly #lines = new WebSocketServer({ server: this.#door }).on("connection", (line) => {
    this.linesTaken += 1;
    line.on("message", (words, isSound) => { if (!isSound) this.#takes(JSON.parse((words as Buffer).toString()) as FromTako, line); });
    this.#tells(line, { type: "Welcome", request_id: "pretend" });
  });

  constructor() {
    onRedTell(() => `The voice said aloud: ${JSON.stringify(this.aloud)}`);
  }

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

  async hears(words: string, job = words): Promise<void> {
    const [line] = this.#lines.clients, id = `job-${++this.#jobs}`;
    this.#tells(line!, { type: "UserStartedSpeaking" });
    this.#tells(line!, { type: "ConversationText", role: "user", content: words });
    this.#tells(line!, { type: "EndOfTurn" });
    this.#tells(line!, { type: "FunctionCallRequest", functions: [{ id, name: "delegate", arguments: JSON.stringify({ request: job }), client_side: true }] });
    await comesTrue(`Tako takes over "${job}" from the call`, () => this.#handedOver.has(id));
  }

  says(words: string): void {
    this.#speaks([...this.#lines.clients][0]!, words);
  }

  async isAskedToSay(words: string, times = 1): Promise<void> {
    await comesTrue(`the voice says "${words}", ${times} times`, () => this.aloud.filter((one) => one.includes(words)).length >= times);
  }

  async hasFallenSilent(): Promise<void> {
    await comesTrue("the last words of the voice have come out of the speaker", () => performance.now() > this.#soundsUntil + THE_SPEAKER_LAGS_MS);
  }

  speaksFor(seconds: number): void {
    this.#soundsForS = seconds;
  }

  #takes({ type, id, message }: FromTako, line: WebSocket): void {
    if (type === "Settings") this.#tells(line, { type: "SettingsApplied" });
    if (type === "FunctionCallResponse") this.#handedOver.add(id!);
    if (type === "InjectAgentMessage") this.#speaks(line, message!);
  }

  #speaks(line: WebSocket, words: string): void {
    line.send(Buffer.alloc(BYTES_OF_A_SECOND * this.#soundsForS));
    this.#soundsUntil = performance.now() + this.#soundsForS * 1_000;
    this.#tells(line, { type: "ConversationText", role: "assistant", content: words });
    this.#tells(line, { type: "AgentAudioDone" });
    this.aloud.push(words);
  }

  #tells(line: WebSocket, message: Record<string, unknown>): void {
    line.send(JSON.stringify(message));
  }
}
