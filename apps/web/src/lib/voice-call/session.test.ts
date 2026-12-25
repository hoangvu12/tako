import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MicError } from "../voice-input/mic-capture";
import { callReplyOwner, callReplyStream } from "../spoken-reply-stream";
import { VoiceCallSession, type CallActions, type CallIo } from "./session";
import { CallPlayer } from "./player";
import { voiceVocabulary, type VocabTerm } from "../voice-input/vocabulary";

const QUIET = 0.0005;
const VOICE = 0.05;

const MAKING_MS = 1_500;
const SOUND_MS = 2_000;

class Loudspeaker {
  destination = {};
  get currentTime() { return Date.now() / 1_000; }
  private node() {
    const param = () => ({ value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} });
    return { connect() {}, gain: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() };
  }
  createGain() { return this.node(); }
  createDynamicsCompressor() { return this.node(); }
  createAnalyser() { return { ...this.node(), fftSize: 0 }; }
  createBufferSource() {
    const source = { ...this.node(), onended: () => {}, stop() {}, start: (at: number) => { setTimeout(() => source.onended(), (at - this.currentTime) * 1_000 + SOUND_MS); } };
    return source;
  }
  async decodeAudioData() { return { duration: SOUND_MS / 1_000 }; }
  async resume() {}
  async close() {}
}

function harness(opts: { realPlayer?: boolean; vocabulary?: VocabTerm[]; heard?: string[]; micError?: MicError; model?: "ready" | "missing"; language?: string; serverHears?: boolean; accountVoice?: boolean } = {}) {
  let clock = 0;
  let feed: ((frame: Float32Array) => void) | null = null;
  let loseMic: (reason: MicError["reason"]) => void = () => {};
  let online = true;
  const heard = [...(opts.heard ?? ["what's on my calendar"])];
  const requests: string[] = [];
  const chimes: string[] = [];
  const mic = { stream: {} as MediaStream, setMuted: vi.fn(), close: vi.fn() };
  const player = {
    speaking: false,
    begin: vi.fn(() => { player.speaking = true; return { push: vi.fn(), end: vi.fn(async () => {}), prepare: vi.fn(async (t: string) => [t]), identify: vi.fn(), cancel: vi.fn(), fail: vi.fn() }; }),
    say: vi.fn(async () => {}),
    stop: vi.fn(() => { player.speaking = false; }),
    duck: vi.fn(),
    level: () => 0,
    close: vi.fn(),
  };
  let render: ((text: string, signal: AbortSignal) => Promise<ArrayBuffer>) | null = null;
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    requests.push(`${init?.method ?? "GET"} ${url}`);
    if (!online) throw new TypeError("Failed to fetch");
    if (url === "/api/voice/local") return Response.json({ available: true, model: { phase: opts.model ?? "ready" } });
    if (url === "/api/voice/local/transcribe?partial=1") return Response.json({ text: heard[0] ?? "" });
    if (url === "/api/voice/local/transcribe") return Response.json({ text: heard.shift() ?? "" });
    if (url.startsWith("/api/tts/transcribe")) return Response.json({ text: heard.shift() ?? "" });
    if (url === "/api/tts/speak") return new Response(new ArrayBuffer(8));
    if (url === "/api/voice/local/speak") {
      if (opts.realPlayer) await new Promise((made) => { setTimeout(made, MAKING_MS); });
      return new Response(new ArrayBuffer(8));
    }
    if (url === "/api/tts/prepare") return Response.json({ utterances: [JSON.parse(String(init?.body)).text] });
    return new Response("{}", { status: 404 });
  });
  const io: Partial<CallIo> = {
    fetch: fetchImpl as unknown as typeof fetch,
    openMic: async (onFrame, onLost) => {
      requests.push("microphone");
      if (opts.micError) throw opts.micError;
      feed = onFrame;
      loseMic = onLost;
      return mic;
    },
    player: (renderClip, prepare, events) => {
      if (opts.realPlayer) return new CallPlayer(renderClip, prepare, events);
      render = renderClip;
      return player as unknown as CallPlayer;
    },
    now: () => clock,
    chime: async (kind) => { chimes.push(kind); },
  };
  const actions: CallActions & { sent: Array<[string, string]>; decided: Array<[string, boolean]>; answered: Array<[string, string]> } = {
    sent: [], decided: [], answered: [],
    send(text, callId) { this.sent.push([text, callId]); },
    decide(requestId, allow) { this.decided.push([requestId, allow]); },
    answer(messageId, text) { this.answered.push([messageId, text]); },
  };
  const session = new VoiceCallSession({ id: "bot-1", threadId: "thread-1" }, actions, { voice: "af_heart", speed: 1, io, language: opts.language, serverHears: opts.serverHears, accountVoice: opts.accountVoice, vocabulary: opts.vocabulary });
  const frames = async (amplitude: number, count: number) => {
    for (let i = 0; i < count; i += 1) {
      clock += 32;
      feed?.(new Float32Array(512).fill(amplitude));
      await vi.advanceTimersByTimeAsync(32);
    }
  };
  const settle = async () => {
    for (let i = 0; i < 10; i += 1) await vi.advanceTimersByTimeAsync(0);
  };
  return { session, actions, player, mic, frames, settle, requests, chimes, render: (text: string) => render!(text, new AbortController().signal), loseMic: (reason: MicError["reason"]) => loseMic(reason), goOffline: () => { online = false; }, advance: async (ms: number) => { clock += ms; await vi.advanceTimersByTimeAsync(ms); } };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("VoiceCallSession", () => {
  it("sends what the person said once they stop, marked as said on this call", async () => {
    const { session, actions, frames, settle } = harness();
    await session.start();
    expect(session.state.phase).toBe("listening");
    expect(callReplyOwner("thread-1")).toEqual({ botId: "bot-1" });
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    expect(session.state.phase).toBe("hearing");
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent).toEqual([["what's on my calendar", session.callId]]);
    expect(session.state.phase).toBe("thinking");
    expect(session.timings).toHaveLength(1);
    expect(session.timings[0]!.endpoint).toBeGreaterThanOrEqual(540);
    session.close();
    expect(callReplyOwner("thread-1")).toBeNull();
  });

  it("sends nothing for a click or for words it could not make out", async () => {
    const { session, actions, frames, settle } = harness({ heard: [""] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 1);
    await frames(QUIET, 40);
    await frames(VOICE, 20);
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent).toEqual([]);
    expect(session.state.phase).toBe("listening");
  });

  it("waits after a trailing 'and', then sends both halves as one line", async () => {
    const { session, actions, frames, settle } = harness({ heard: ["book a table for two and", "make it eight pm"] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 20);
    await frames(QUIET, 22);
    await settle();
    expect(actions.sent).toEqual([]);
    await frames(VOICE, 20);
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent.map(([text]) => text)).toEqual(["book a table for two and make it eight pm"]);
  });

  it("sends a trailing 'and' on its own once the pause runs out", async () => {
    const { session, actions, frames, settle, advance } = harness({ heard: ["so um"] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 20);
    await frames(QUIET, 22);
    await settle();
    await advance(1_000);
    expect(actions.sent).toEqual([]);
    await advance(600);
    expect(actions.sent.map(([text]) => text)).toEqual(["so um"]);
  });

  it("sends a question as soon as the person stops", async () => {
    const { session, actions, frames, settle } = harness({ heard: ["What's on my calendar tomorrow?"] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    await frames(QUIET, 22);
    await settle();
    expect(actions.sent.map(([text]) => text)).toEqual(["What's on my calendar tomorrow?"]);
    expect(session.timings[0]!.sent).toBeLessThan(700);
  });

  it("sends a finished sentence after a short beat, and a breath before then still joins it", async () => {
    const { session, actions, frames, settle } = harness({ heard: ["Book a table for two.", "Make it eight pm."] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    await frames(QUIET, 24);
    await settle();
    expect(actions.sent).toEqual([]);
    await frames(VOICE, 25);
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent.map(([text]) => text)).toEqual(["Book a table for two. Make it eight pm."]);
    expect(session.timings[0]!.sent).toBeGreaterThanOrEqual(800);
    expect(session.timings[0]!.sent).toBeLessThan(1_000);
  });

  it("waits out a pause for breath mid-sentence and sends the whole sentence once", async () => {
    const { session, actions, frames, settle } = harness({ language: "pt-BR", serverHears: true, accountVoice: true, heard: ["eu queria marcar uma reunião", "amanhã às três da tarde"] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 30);
    await frames(QUIET, 26);
    await settle();
    expect(actions.sent).toEqual([]);
    expect(session.state.heard).toBe("eu queria marcar uma reunião");
    await frames(VOICE, 30);
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent.map(([text]) => text)).toEqual(["eu queria marcar uma reunião amanhã às três da tarde"]);
  });

  it("still sends a held line when a noise after it turns out to have no words", async () => {
    const { session, actions, frames, settle, advance } = harness({ heard: ["book a table for two and", ""] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 20);
    await frames(QUIET, 22);
    await frames(VOICE, 10);
    await frames(QUIET, 22);
    await settle();
    await advance(2_400);
    expect(actions.sent.map(([text]) => text)).toEqual(["book a table for two and"]);
  });

  it.each([
    ["a reply", (_session: VoiceCallSession, id: string) => callReplyStream.completeBotText("thread-1", id, "You have two meetings.", callReplyOwner("thread-1"))],
    ["a question", (session: VoiceCallSession, id: string) => session.update({ busy: true, approval: { requestId: id, prompt: "Can Scout run a command?" }, question: null, step: null })],
  ])("shows the bot speaking only while %s can be heard, not while it is being made", async (_what, speak) => {
    vi.stubGlobal("AudioContext", Loudspeaker);
    const { session, advance } = harness({ realPlayer: true });
    await session.start();
    for (const id of ["first", "one that cuts the first off"]) {
      speak(session, id);
      await advance(MAKING_MS - 100);
      expect(session.state.phase).toBe("thinking");
      await advance(200);
      expect(session.state.phase).toBe("speaking");
    }
    await advance(SOUND_MS - 200);
    expect(session.state.phase).toBe("speaking");
    await advance(300);
    expect(session.state.phase).toBe("listening");
    session.close();
  });

  it("cuts the bot off when the person keeps talking over it", async () => {
    const { session, player, frames } = harness();
    await session.start();
    await frames(QUIET, 15);
    player.speaking = true;
    await frames(VOICE, 7);
    expect(player.duck).toHaveBeenCalledWith(true);
    expect(player.stop).not.toHaveBeenCalled();
    await frames(VOICE, 10);
    expect(player.stop).toHaveBeenCalled();
    expect(session.state.phase).toBe("hearing");
  });

  it("holds a reply that lands while the person is still talking until they finish, instead of talking over them", async () => {
    const { session, player, actions, frames, settle } = harness({ heard: ["What's on my calendar?", "And Friday?"] });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    await frames(QUIET, 22);
    await settle();
    expect(actions.sent).toHaveLength(1);
    await frames(VOICE, 5);
    expect(player.begin).not.toHaveBeenCalled();
    (session as unknown as { replyStream(): unknown }).replyStream();
    const gate = (player.begin.mock.calls.at(-1) as unknown as [(text: string, index: number) => Promise<void>])[0];
    player.speaking = true;
    let played = false;
    void gate("You have two meetings.", 0).then(() => { played = true; });
    await frames(VOICE, 20);
    await settle();
    expect(player.stop).not.toHaveBeenCalled();
    expect(played).toBe(false);
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent.map(([text]) => text)).toEqual(["What's on my calendar?", "And Friday?"]);
    expect(played).toBe(true);
  });

  it("mends the names it hears against the person's bots and the products they use", async () => {
    const { session, actions, frames, settle } = harness({ heard: ["Ask juno to check the Tako logs?"], vocabulary: voiceVocabulary({ bots: [{ name: "Juno" }] }) });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    await frames(QUIET, 22);
    await settle();
    expect(actions.sent.map(([text]) => text)).toEqual(["Ask Juno to check the Tako logs?"]);
  });

  it("only dips the bot for a short noise, then lets it finish", async () => {
    const { session, player, actions, frames, settle, requests } = harness();
    await session.start();
    await frames(QUIET, 15);
    player.speaking = true;
    await frames(VOICE, 7);
    await frames(QUIET, 4);
    expect(player.duck).toHaveBeenLastCalledWith(true);
    await frames(QUIET, 22);
    await settle();
    expect(player.duck).toHaveBeenLastCalledWith(false);
    expect(player.stop).not.toHaveBeenCalled();
    expect(actions.sent).toEqual([]);
    expect(requests.filter((r) => r.includes("/transcribe"))).toEqual([]);
  });

  it("reads out an approval and takes a spoken yes as the answer", async () => {
    const { session, player, actions, frames, settle } = harness({ heard: ["yes go ahead"] });
    await session.start();
    session.update({ busy: true, approval: { requestId: "req-1", prompt: "Can Scout run a command?" }, question: null, step: null });
    expect(player.say).toHaveBeenCalledWith("Can Scout run a command?");
    await frames(QUIET, 15);
    await frames(VOICE, 20);
    await frames(QUIET, 40);
    await settle();
    expect(actions.decided).toEqual([["req-1", true]]);
    expect(actions.sent).toEqual([]);
  });

  it("reads a step the bot starts, but not one from before the call", async () => {
    const { session, player } = harness();
    session.skipSteps(["old"]);
    await session.start();
    session.update({ busy: true, approval: null, question: null, step: { id: "old", tool: "WebSearch" } });
    expect(player.say).not.toHaveBeenCalled();
    session.update({ busy: true, approval: null, question: null, step: { id: "new", tool: "mcp__apps__find_app_actions" } });
    expect(player.say).toHaveBeenCalledWith("One sec, I'm checking");
  });

  it("speaks human lines while a bot works, six seconds apart and never the same twice in a row", async () => {
    const { session, player, advance } = harness();
    await session.start();
    const step = (id: string, tool: string) => session.update({ busy: true, approval: null, question: null, step: { id, tool } });
    step("s1", "Bash");
    step("s2", "Read");
    await advance(6_500);
    step("s3", "mcp__apps__find_app_actions");
    await advance(6_500);
    step("s4", "WebSearch");
    await advance(6_500);
    step("s5", "WebSearch");
    await advance(6_500);
    step("s6", "mcp__agents__ask_bot");
    const said = player.say.mock.calls.map((call) => (call as unknown[])[0]);
    expect(said).toEqual(["One sec, I'm checking", "Still checking, hang on", "Checking online, one sec", "One sec, I'm checking", "Checking with the team"]);
    for (let i = 1; i < said.length; i += 1) expect(said[i]).not.toBe(said[i - 1]);
    expect(said.join(" ")).not.toMatch(/running|find_app|mcp|Bash/i);
  });

  it("says each step plainly in Detailed, and nothing in Off", async () => {
    const detailed = harness();
    await detailed.session.start();
    detailed.session.update({ busy: true, approval: null, question: null, step: { id: "a", tool: "mcp__apps__find_app_actions" }, progress: "detailed" });
    await detailed.advance(6_500);
    detailed.session.update({ busy: true, approval: null, question: null, step: { id: "b", tool: "Read" }, progress: "detailed" });
    expect(detailed.player.say.mock.calls.map((call) => (call as unknown[])[0])).toEqual(["Working on it", "reading a file"]);

    const off = harness();
    await off.session.start();
    off.session.update({ busy: true, approval: null, question: null, step: { id: "a", tool: "Bash" }, progress: "off" });
    expect(off.player.say).not.toHaveBeenCalled();
  });

  it("hears nothing while muted", async () => {
    const { session, mic, actions, frames, settle } = harness();
    await session.start();
    await frames(QUIET, 15);
    session.setMuted(true);
    expect(mic.setMuted).toHaveBeenCalledWith(true);
    await frames(VOICE, 20);
    await frames(QUIET, 40);
    await settle();
    expect(actions.sent).toEqual([]);
    expect(session.state.muted).toBe(true);
  });

  it("says when the microphone is blocked", async () => {
    const { session } = harness({ micError: new MicError("microphone-blocked") });
    await session.start();
    expect(session.state).toMatchObject({ phase: "error", error: { kind: "microphone-blocked" } });
  });

  it("says the voice has to be downloaded first, without downloading it or opening the microphone", async () => {
    const { session, requests } = harness({ model: "missing" });
    await session.start();
    expect(session.state.error).toEqual({ kind: "voice-missing" });
    expect(requests).toEqual(["GET /api/voice/local"]);
  });

  it("ends when the microphone is lost during the call, and says why", async () => {
    const { session, actions, mic, loseMic, frames, advance } = harness();
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    loseMic("microphone-missing");
    await advance(3_000);
    expect(session.state).toMatchObject({ phase: "error", error: { kind: "microphone-missing" } });
    expect(mic.close).toHaveBeenCalled();
    expect(actions.sent).toEqual([]);
    expect(callReplyOwner("thread-1")).toBeNull();
  });

  it("says when the home computer is gone, instead of losing what was said without a word", async () => {
    const { session, frames, settle, goOffline } = harness();
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 25);
    goOffline();
    await frames(QUIET, 40);
    await settle();
    expect(session.state.error).toEqual({ kind: "unreachable" });
  });

  it("hands the call back to Take turns where the built-in voice cannot run", async () => {
    const { session, requests } = harness();
    requests.length = 0;
    const blocked = new VoiceCallSession({ id: "b", threadId: "t" }, { send() {}, decide() {}, answer() {} }, {
      voice: "af_heart", speed: 1,
      io: { fetch: (async () => Response.json({ available: false, model: { phase: "missing" } })) as unknown as typeof fetch, openMic: async () => ({ stream: {} as MediaStream, setMuted() {}, close() {} }), now: () => 0, chime: async () => {} },
    });
    await blocked.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(blocked.state).toMatchObject({ phase: "error", error: { kind: "unsupported" } });
    session.close();
  });

  it("clears the live caption when a line is sent, and starts the next one from its own first words", async () => {
    const { session, frames, settle } = harness({ heard: ["right so the plan works", "what about friday"] });
    const shown: string[] = [];
    session.subscribe(() => {
      if (shown.at(-1) !== session.state.heard) shown.push(session.state.heard);
    });
    await session.start();
    await frames(QUIET, 15);
    await frames(VOICE, 30);
    expect(session.state.heard).toBe("right so the plan works");
    await frames(QUIET, 40);
    await settle();
    expect(session.state.heard).toBe("");
    await frames(VOICE, 2);
    await frames(VOICE, 2);
    expect(session.state.phase).toBe("hearing");
    expect(["", "what about friday"]).toContain(session.state.heard);
    await frames(VOICE, 26);
    expect(session.state.heard).toBe("what about friday");
    expect(shown).not.toContain("right so the plan works what about friday");
    session.setMuted(true);
    expect(session.state.heard).toBe("");
  });

  it("chimes once when the call connects and once when it ends, and never for a call that did not connect", async () => {
    const { session, chimes } = harness();
    await session.start();
    expect(chimes).toEqual(["start"]);
    session.endChime();
    session.close();
    expect(chimes).toEqual(["start", "end"]);
    const failed = harness({ micError: new MicError("microphone-blocked") });
    await failed.session.start();
    failed.session.close();
    expect(failed.chimes).toEqual([]);
  });
  describe("in a language the built-in voice does not know", () => {
    it("hears Russian with the key that can listen, in Russian, never with the English-only built-in hearer", async () => {
      const { session, actions, frames, settle, requests } = harness({ language: "ru", serverHears: true, accountVoice: true, heard: ["какая погода завтра"] });
      await session.start();
      await frames(QUIET, 15);
      await frames(VOICE, 25);
      await frames(QUIET, 40);
      await settle();
      expect(actions.sent.map(([text]) => text)).toEqual(["какая погода завтра"]);
      expect(requests).toContain("POST /api/tts/transcribe?language=ru");
      expect(requests.some((line) => line.includes("/api/voice/local/transcribe"))).toBe(false);
    });

    it("has no call where nothing here hears or speaks it", async () => {
      for (const setUp of [{}, { serverHears: true }, { accountVoice: true }]) {
        const { session } = harness({ language: "ru", ...setUp });
        await session.start();
        expect(session.state.error).toEqual({ kind: "unsupported" });
      }
    });

    it("speaks with the voice set up in Settings when there is one, since it knows more languages", async () => {
      const { session, render, requests } = harness({ language: "ru", serverHears: true, accountVoice: true });
      await session.start();
      await render("привет");
      expect(requests).toContain("POST /api/tts/speak");
      expect(requests).not.toContain("POST /api/voice/local/speak");
    });

    it("an English call still hears and speaks with the built-in voice", async () => {
      const { session, actions, frames, settle, requests, render } = harness({ language: "en-GB", serverHears: true, accountVoice: true });
      await session.start();
      await frames(QUIET, 15);
      await frames(VOICE, 25);
      await frames(QUIET, 40);
      await settle();
      expect(actions.sent).toHaveLength(1);
      await render("hello");
      expect(requests).toEqual(expect.arrayContaining(["POST /api/voice/local/transcribe", "POST /api/voice/local/speak"]));
      expect(requests.some((line) => line.startsWith("POST /api/tts/"))).toBe(false);
    });
  });
});
