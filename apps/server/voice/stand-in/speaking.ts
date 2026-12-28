import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

import { XAI_LANGUAGES } from "../languages.ts";
import { answer, bodyOf, STAND_IN_KEYS, type Message } from "./call.ts";

interface Listener {
  hear(piece: Buffer): void;
  end(): void;
}

export interface SpeakingStandIn {
  env: { TAKO_SPEAKING_API: string };
  sound: Buffer[];
  firstSoundAfterMs: number;
  holdsTheRest: Promise<void> | null;
  dropsAfterFirstPiece: boolean;
  asked: Message[];
  elevenLabsVoices: Array<{ voice_id: string; name: string; description: string | null; preview_url: string | null }>;
  tooManyAtOnce: boolean;
  answersWrongKeyWith: number;
  listedButRefused: Set<string>;
  openAiModels: string[];
  undocumentedOpenAiModelRefusal: "when-connecting" | "on-the-line";
  openAiFailsAfterSoundWith: string | null;
  geminiEndsWith: Message;
  geminiRefusesWith: { status: number; error: Message } | null;
  grokRefusesConnectionWith: number | null;
  grokAnswersGoneVoiceWith: number;
  grokFailsAfterSound: boolean;
  piecesSent: number;
  readonly open: number;
  stop(): Promise<void>;
}

const ELEVENLABS_VOICES = [{ voice_id: "rachel", name: "Rachel", description: "Calm", preview_url: "https://storage.googleapis.com/eleven-public-prod/rachel.mp3" }, { voice_id: "adam", name: "Adam", description: null, preview_url: null }];
const REALTIME_VOICES = ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar"];
const DIALOGUE_MODELS = ["eleven_v4_turbo", "eleven_v4", "eleven_v3_conversational"];
const GEMINI_MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
const GROK_VOICES = [{ voice_id: "eve", name: "Eve" }, { voice_id: "ara", name: "Ara" }];
const GEMINI_FINISHED = { event_type: "interaction.completed", interaction: { status: "completed" } };
const keyIn = ({ headers, url = "" }: IncomingMessage) => {
  if (url.startsWith("/elevenlabs/")) return headers["xi-api-key"];
  if (url.startsWith("/gemini/")) return headers["x-goog-api-key"];
  return new RegExp(`^${url.startsWith("/deepgram/") ? "Token" : "Bearer"} (.+)$`).exec(headers.authorization ?? "")?.[1];
};

export async function startSpeakingStandIn(): Promise<SpeakingStandIn> {
  let open = 0;
  const asked: Message[] = [], listedButRefused = new Set<string>();
  const sockets = new WebSocketServer({ noServer: true });

  const statusFor = (key: unknown) => key === STAND_IN_KEYS.good ? 200 : key === STAND_IN_KEYS.empty ? 402 : standIn.answersWrongKeyWith;

  const watch = (line: ServerResponse | WebSocket) => {
    open += 1;
    line.on("close", () => { open -= 1; });
  };

  async function speak(line: ServerResponse | WebSocket, { hear, end }: Listener): Promise<void> {
    let gone = false;
    line.on("close", () => { gone = true; });
    if (standIn.firstSoundAfterMs) await new Promise((resolve) => setTimeout(resolve, standIn.firstSoundAfterMs));
    for (const [at, piece] of standIn.sound.entries()) {
      if (at === 1) {
        if (standIn.dropsAfterFirstPiece) return void ("terminate" in line ? line.terminate() : line.destroy());
        await standIn.holdsTheRest;
      }
      if (gone) return;
      hear(piece);
      standIn.piecesSent += 1;
      await new Promise((resolve) => setImmediate(resolve));
    }
    end();
  }

  const speakInBody = (response: ServerResponse) => {
    response.writeHead(200, { "content-type": "audio/pcm" });
    void speak(response, { hear: (piece) => response.write(piece), end: () => response.end() });
  };

  async function elevenLabs(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    if (url.pathname === "/elevenlabs/v2/voices") {
      const from = Number(url.searchParams.get("next_page_token") ?? 0), more = from + 1 < standIn.elevenLabsVoices.length;
      return answer(response, 200, { voices: standIn.elevenLabsVoices.slice(from, from + 1), has_more: more, next_page_token: more ? String(from + 1) : null });
    }
    const voice = /^\/elevenlabs\/v1\/text-to-speech\/([^/]+)\/stream$/.exec(url.pathname)?.[1];
    if (!voice) return answer(response, 404);
    if (request.method !== "POST") return answer(response, 405);
    const refuse = (status: number, code: string, param?: string) => answer(response, status, { detail: { type: "validation_error", code, message: "No.", param } });
    const body = await bodyOf(request);
    if (listedButRefused.has(body.model_id)) return refuse(400, "unsupported_model", "model_id");
    if (!standIn.elevenLabsVoices.some(({ voice_id }) => voice_id === voice)) return refuse(404, "voice_not_found");
    if (url.searchParams.get("output_format") !== "pcm_24000") return refuse(400, "invalid_output_format");
    watch(response);
    asked.push({ voice, ...body });
    speakInBody(response);
  }

  async function deepgram(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    if (url.pathname === "/deepgram/v1/auth/token") return answer(response, 200, { scopes: ["member"] });
    if (url.pathname !== "/deepgram/v2/speak") return answer(response, 404);
    if (request.method !== "POST") return answer(response, 405);
    const { model = "", encoding, container, sample_rate, speed = "1" } = Object.fromEntries(url.searchParams), refuse = (err_msg: string) => answer(response, 400, { err_code: "Bad Request", err_msg });
    const [, language] = /^flux-[a-z]+-([a-z]{2})$/.exec(model) ?? [];
    if (!language || listedButRefused.has("flux")) return refuse("Bad Request: No such model/language/tier combination found.");
    if (encoding !== "linear16" || container !== "none" || sample_rate !== "24000") return refuse("Unsupported audio format.");
    if (Math.abs(Number(speed) - 1) > (language === "en" ? 0.5 : 0.151)) return refuse("SPEED_OUT_OF_RANGE");
    const { text } = await bodyOf(request);
    if (text.length > 2_000) return answer(response, 413, { err_code: "PAYLOAD_TOO_LARGE", err_msg: "Input text exceeds the limit." });
    watch(response);
    asked.push({ model, speed: Number(speed), text });
    speakInBody(response);
  }

  /** aistudio.google.com/docs/speech-generation#streaming and /docs/api-errors, read 2026-12-27. */
  async function gemini(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const looksUp = /^\/gemini\/v1beta\/models\/(.+)$/.exec(url.pathname)?.[1], knows = (model: string) => GEMINI_MODELS.includes(model) && !listedButRefused.has(model);
    if (looksUp) return answer(response, knows(looksUp) ? 200 : 404, {});
    if (url.pathname !== "/gemini/v1beta/interactions") return answer(response, 404);
    if (request.method !== "POST") return answer(response, 405);
    const refuse = (status: number, error: Message) => answer(response, status, { error });
    if (standIn.geminiRefusesWith) return refuse(standIn.geminiRefusesWith.status, standIn.geminiRefusesWith.error);
    const { model, stream, store, input, response_format: format, generation_config: config } = await bodyOf(request);
    if (!knows(model)) return refuse(404, { code: "model_not_found", message: "No." });
    const [{ type, text, annotations = [] }] = input[0].content, tell = (message: Message) => response.write(`event: ${message.event_type}\ndata: ${JSON.stringify(message)}\n\n`);
    if (input[0].type !== "user_input" || type !== "text" || annotations.some((one: Message) => one.type !== "speech_metadata")) return refuse(400, { code: "invalid_request", message: "No." });
    if (!stream || format.type !== "audio" || format.mime_type !== "audio/l16" || format.sample_rate !== 24_000) return refuse(400, { code: "invalid_request", message: "No." });
    watch(response);
    asked.push({ model, store, text, voice: config.speech_config[0].voice, style: annotations[0]?.style });
    response.writeHead(200, { "content-type": "text/event-stream" });
    tell({ event_type: "interaction.created", interaction: { status: "in_progress" } });
    tell({ event_type: "step.start", index: 0, step: { type: "model_output" } });
    void speak(response, {
      hear: (piece) => tell({ event_type: "step.delta", index: 0, delta: { type: "audio", mime_type: "audio/l16", data: piece.toString("base64") } }),
      end: () => {
        tell({ event_type: "step.stop", index: 0 });
        tell(standIn.geminiEndsWith);
        response.end("event: done\ndata: [DONE]\n\n");
      },
    });
  }

  /** elevenlabs.io/docs/api-reference/text-to-dialogue/ttd-websocket, read 2026-12-27. */
  function elevenLabsDialogue(ws: WebSocket, query: URLSearchParams): (message: Message) => void {
    const tell = (message: Message) => ws.send(JSON.stringify(message)), model = query.get("model_id") ?? "";
    const refuse = (error: string, param: string | null) => {
      tell({ message: "No.", error, code: 1008, param });
      ws.close(1008);
    };
    let voices: string[] | null = null;
    const said: Message = { model_id: model, language_code: query.get("language_code") ?? undefined, text: "" };
    return (message) => {
      if (ws.readyState !== ws.OPEN) return;
      if (!voices) {
        voices = message.voices ?? [];
        if (!DIALOGUE_MODELS.includes(model) || listedButRefused.has(model)) return refuse("unsupported_model", "model_id");
        if (voices!.length !== 1 || !standIn.elevenLabsVoices.some(({ voice_id }) => voice_id === voices![0])) return refuse("voice_not_found", "voices");
        if (query.get("output_format") !== "pcm_24000") return refuse("invalid_output_format", "output_format");
      }
      for (const { text, voice_id } of message.inputs ?? []) Object.assign(said, { text: said.text + text, voice: voice_id });
      if (!message.close_socket) return;
      asked.push(said);
      void speak(ws, {
        hear: (piece) => tell({ audio: piece.toString("base64"), alignment: null }),
        end: () => {
          tell({ is_final_audio_for_turn: true });
          tell({ is_final: true });
          ws.close(1000);
        },
      });
    };
  }

  /** developers.openai.com/api/docs/guides/realtime-conversations, read 2026-12-27. */
  function openAi(ws: WebSocket, query: URLSearchParams): (message: Message) => void {
    const tell = (message: Message) => ws.send(JSON.stringify(message)), model = query.get("model") ?? "";
    const refuse = (code: string) => tell({ type: "error", error: { type: "invalid_request_error", code, message: "No." } });
    tell({ type: "session.created", session: { type: "realtime" } });
    let session: Message = {};
    return (message) => {
      if (listedButRefused.has(model)) return refuse("model_not_found");
      if (message.type === "session.update") {
        const { format, speed, voice } = message.session.audio.output;
        if (message.session.type !== "realtime" || format.type !== "audio/pcm" || format.rate !== 24_000 || speed < 0.25 || speed > 1.5 || !REALTIME_VOICES.includes(voice)) return refuse("invalid_value");
        session = message.session;
        return tell({ type: "session.updated", session });
      }
      if (message.type !== "response.create") return refuse("invalid_event");
      asked.push({ model, voice: session.audio.output.voice, speed: session.audio.output.speed, instructions: session.instructions, text: message.response.input[0].content[0].text });
      tell({ type: "response.created", response: { status: "in_progress" } });
      void speak(ws, {
        hear: (piece) => tell({ type: "response.output_audio.delta", delta: piece.toString("base64") }),
        end: () => {
          tell({ type: "response.output_audio.done" });
          tell({ type: "response.done", response: standIn.openAiFailsAfterSoundWith ? { status: "failed", status_details: { type: "failed", error: { code: standIn.openAiFailsAfterSoundWith } } } : { status: "completed", status_details: null } });
        },
      });
    };
  }

  /** docs.grok.com/tts-streaming.ws.json, read 2026-12-27. */
  function grok(ws: WebSocket, query: URLSearchParams): (message: Message) => void {
    const tell = (message: Message) => ws.send(JSON.stringify(message)), { voice = "eve", language, speed } = Object.fromEntries(query);
    let text = "";
    return (message) => {
      if ([...(message.delta ?? "")].length > 60_000) return tell({ type: "error", message: "No." });
      if (message.type === "text.delta") text += message.delta;
      if (message.type !== "text.done") return;
      asked.push({ voice, language, speed: Number(speed), text });
      void speak(ws, {
        hear: (piece) => tell({ type: "audio.delta", delta: piece.toString("base64") }),
        end: () => tell(standIn.grokFailsAfterSound ? { type: "error", message: "TTS failed: internal error" } : { type: "audio.done", trace_id: "trace" }),
      });
    };
  }

  function grokStatus(query: URLSearchParams): number {
    if (standIn.grokRefusesConnectionWith) return standIn.grokRefusesConnectionWith;
    const { voice = "eve", language, codec, sample_rate, speed = "1" } = Object.fromEntries(query);
    if (!GROK_VOICES.some(({ voice_id }) => voice_id === voice)) return standIn.grokAnswersGoneVoiceWith;
    return ["auto", ...XAI_LANGUAGES].includes(language ?? "") && codec === "pcm" && sample_rate === "24000" && Number(speed) >= 0.7 && Number(speed) <= 1.5 ? 200 : 400;
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), status = statusFor(keyIn(request));
    if (status === 200 && standIn.tooManyAtOnce) return answer(response, 429, { detail: { type: "rate_limit_error", code: "concurrent_limit_exceeded" } });
    if (status !== 200 && url.pathname.startsWith("/gemini/")) return answer(response, status, { error: { code: status === 402 ? "payment_required" : "authentication", message: "No." } });
    if (status !== 200) return answer(response, status, { detail: { code: status === 402 ? "insufficient_credits" : "invalid_api_key" } });
    if (url.pathname === "/openai/v1/models") return answer(response, 200, { data: standIn.openAiModels.map((id) => ({ id })) });
    if (url.pathname === "/xai/v1/tts/voices") return answer(response, 200, { voices: GROK_VOICES });
    if (url.pathname === "/xai/v1/custom-voices") return answer(response, 200, { voices: [] });
    void (url.pathname.startsWith("/deepgram/") ? deepgram : url.pathname.startsWith("/gemini/") ? gemini : elevenLabs)(request, response, url).catch(() => answer(response, 500));
  });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), allowed = statusFor(keyIn(request));
    const answerer = { "/elevenlabs/v1/text-to-dialogue/stream-input": elevenLabsDialogue, "/openai/v1/realtime": openAi, "/xai/v1/tts": grok }[url.pathname];
    const isUnknown = !answerer || (standIn.undocumentedOpenAiModelRefusal === "when-connecting" && listedButRefused.has(url.searchParams.get("model") ?? ""));
    const status = allowed !== 200 ? allowed : isUnknown ? 404 : answerer === grok ? grokStatus(url.searchParams) : 200;
    if (!answerer || status !== 200) return void socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
    sockets.handleUpgrade(request, socket, head, (ws) => {
      watch(ws);
      const take = answerer(ws, url.searchParams);
      ws.on("message", (data) => take(JSON.parse(String(data)) as Message));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const standIn: SpeakingStandIn = {
    env: { TAKO_SPEAKING_API: `http://127.0.0.1:${(server.address() as AddressInfo).port}` },
    sound: [], firstSoundAfterMs: 0, holdsTheRest: null, dropsAfterFirstPiece: false, openAiModels: ["gpt-realtime-2.1-mini", "gpt-realtime-2.1"], undocumentedOpenAiModelRefusal: "on-the-line", openAiFailsAfterSoundWith: null, geminiEndsWith: GEMINI_FINISHED, geminiRefusesWith: null, grokRefusesConnectionWith: null, grokAnswersGoneVoiceWith: 404, grokFailsAfterSound: false, asked, elevenLabsVoices: [...ELEVENLABS_VOICES], tooManyAtOnce: false, answersWrongKeyWith: 401, listedButRefused, piecesSent: 0,
    get open() { return open; },
    stop: async () => {
      for (const ws of sockets.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  return standIn;
}
