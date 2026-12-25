import { startFakeOpenAiLive, type FakeLiveSession, type FakeOpenAiLive } from "../../testing/fake-openai-live.ts";
import { ON_IT, STAND_IN_KEYS, StandInCall, type Message, type StandIn } from "./call.ts";

const LONGEST_APPEND_BYTES = 500;

/** Speaks the messages of GPT-Live's sideband (https://developers.openai.com/api/docs/guides/live-conversations, read 2026-12-25).
 * The sound goes between the page and the service, so none passes here. */
export class OpenAiStandInCall extends StandInCall {
  readonly session: FakeLiveSession;
  private timeMs = 0;
  private saidFrom = 0;

  constructor(session: FakeLiveSession, fake: FakeOpenAiLive) {
    super({
      send: (data) => fake.emit(session.id, JSON.parse(String(data)) as Message),
      drop: () => fake.dropSideband(session.id),
      get closed() { return !session.attached || session.closed; },
    });
    this.session = session;
    this.brief = JSON.stringify(session.body);
  }

  break(): void {
    this.tell({ type: "session.closed", reason: "content", usage: { seconds: 7 } });
  }

  protected personBegan(): void {
    this.timeMs += 2_000;
  }

  protected personSaid(words: string): void {
    for (const delta of words.split(/(?= )/)) this.tell({ type: "session.input_transcript.delta", delta, start_ms: this.timeMs, end_ms: this.timeMs += 200 });
  }

  protected asks(id: string, name: string): void {
    if (name !== "delegate") return;
    this.tell({ type: "session.delegation.created", offset_ms: this.timeMs, delegation: { id, type: "delegation", target: "client" } });
    this.say(ON_IT);
  }

  protected voiceBegan(): void {
    this.saidFrom = this.timeMs;
  }

  protected voiceSounds(pcm: Buffer): void {
    this.timeMs += pcm.length / 48;
  }

  protected voiceSaid(sentence: string): void {
    this.tell({ type: "session.output_transcript.delta", delta: `${sentence} `, start_ms: this.saidFrom, end_ms: this.saidFrom = Math.max(this.timeMs, this.saidFrom + 100) });
  }

  protected voiceEnded(): void {}

  protected take({ type, content }: Message): void {
    if (typeof content === "string" && Buffer.byteLength(content) > LONGEST_APPEND_BYTES) return this.tell({ type: "error", error: { code: "string_above_max_length" } });
    if (type === "session.thinking.append") this.notes.push(content);
    if (type !== "session.commentary.append") return;
    this.toSay.push(content);
    this.say("Here is what came back.");
  }
}

export async function startOpenAiStandIn(): Promise<StandIn<OpenAiStandInCall>> {
  const calls: OpenAiStandInCall[] = [], waiting: Array<(call: OpenAiStandInCall) => void> = [];
  let refusal: number | null = null;
  const callOf = (session: FakeLiveSession) => calls.find((call) => call.session === session);
  const fake = await startFakeOpenAiLive({
    models: ["gpt-live-1.2", "gpt-6.3"],
    statusFor: (key) => key === STAND_IN_KEYS.good ? refusal : key === STAND_IN_KEYS.empty ? 402 : 401,
    onAttach: (session) => {
      const call = new OpenAiStandInCall(session, fake);
      calls.push(call);
      waiting.shift()?.(call);
    },
    onCommand: (session, command) => callOf(session)?.receive(command),
    onDetach: (session) => callOf(session)?.ended(),
  });
  return {
    env: { TAKO_OPENAI_LIVE_URL: fake.url },
    calls,
    refuseKeys: (status) => { refusal = status; },
    nextCall: () => new Promise((resolve) => waiting.push(resolve)),
    stop: () => fake.stop(),
  };
}
