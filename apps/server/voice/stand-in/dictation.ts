import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

import type { DictationServiceId } from "../../../../packages/shared/voice-services.ts";
import { ASSEMBLYAI_LANGUAGES, ISO_639_1, NOVA_3_LANGUAGES, SARVAM_LANGUAGES, SCRIBE_LANGUAGES, SONIOX_LANGUAGES } from "../languages.ts";
import { answer, STAND_IN_KEYS } from "./call.ts";

const LOUD = 0.02 * 32_768;

type Message = Record<string, any>;

export interface DictationStandIn {
  url: string;
  script: string[];
  asked: Message[];
  listedButRefused: Set<string>;
  deepgramListsModels: boolean | "never-answers";
  kept: Set<string>;
  readonly open: number;
  drop(): void;
  mute: boolean;
  elevenLabsEndsWith: string;
  lastWordsAfterMs: number;
  stop(): Promise<void>;
}

/** As Deepgram's list writes them, a model on more than one line included. */
const DEEPGRAM_MODELS = [
  { name: "general", canonical_name: "nova-3-general", architecture: "nova-3", languages: ["en", "multi"], batch: true, streaming: true },
  { name: "medical", canonical_name: "nova-3-medical", architecture: "nova-3", languages: ["en"], batch: true, streaming: true },
  { name: "medical", canonical_name: "nova-3-medical", architecture: "nova-3", languages: ["en-GB"], batch: true, streaming: true },
  { name: "general", canonical_name: "nova-2-general", architecture: "nova-2", languages: ["en", "pt-BR", "multi"], batch: true, streaming: true },
  { name: "recordings", canonical_name: "nova-2-recordings", architecture: "nova-2", languages: ["en"], batch: true, streaming: false },
  { name: "whisper-large", canonical_name: "whisper-large", architecture: "whisper", languages: ["en"], batch: true, streaming: true },
  { name: "flux-general-en", canonical_name: "flux-general-en", architecture: "flux", languages: ["en"], batch: false, streaming: true },
];
const LISTENS_TO = new Map([["nova-3", [...NOVA_3_LANGUAGES, "multi"]], ...DEEPGRAM_MODELS.map(({ canonical_name: id }) => [id, DEEPGRAM_MODELS.filter((one) => one.canonical_name === id).flatMap(({ languages }) => languages)] as const)]);

const takes = (published: readonly string[], sent: readonly string[] | string | null | undefined): boolean => [sent ?? []].flat().every((code) => published.includes(code));
const RECORDING_LANGUAGES: Partial<Record<string, readonly string[]>> = { groq: ISO_639_1, own: ISO_639_1, sarvam: [...SARVAM_LANGUAGES, "unknown"] };

const loud = (pcm: Buffer): boolean => {
  let sum = 0;
  for (let at = 0; at + 1 < pcm.length; at += 2) sum += pcm.readInt16LE(at) ** 2;
  return pcm.length > 1 && Math.sqrt(sum / (pcm.length / 2)) > LOUD;
};

class Ear {
  private readonly next: () => string;
  private readonly tell: (words: string, settled: boolean) => void;
  private words: string | null = null;

  constructor(next: () => string, tell: (words: string, settled: boolean) => void) {
    this.next = next;
    this.tell = tell;
  }

  hear(pcm: Buffer): void {
    if (!loud(pcm)) return this.settle();
    if (this.words !== null) return;
    this.words = this.next();
    this.tell(this.words.slice(0, Math.ceil(this.words.length / 2)), false);
  }

  settle(): void {
    if (this.words === null) return;
    this.tell(this.words, true);
    this.words = null;
  }
}

export async function startDictationStandIn(): Promise<DictationStandIn> {
  const script: string[] = [], asked: Message[] = [], kept = new Set<string>(), listedButRefused = new Set<string>();
  const next = () => script.shift() ?? "";

  const live: Partial<Record<DictationServiceId, (ws: WebSocket, tell: (message: Message) => void) => (data: Buffer, binary: boolean) => void>> = {
    deepgram: (ws, tell) => {
      const ear = new Ear(next, (transcript, is_final) => tell({ type: "Results", is_final, speech_final: is_final, channel: { alternatives: [{ transcript }] } }));
      return (data, binary) => {
        if (binary) return ear.hear(data);
        if (JSON.parse(String(data)).type !== "CloseStream") return;
        setTimeout(() => {
          ear.settle();
          tell({ type: "Metadata", duration: 1 });
          ws.close(1000);
        }, standIn.lastWordsAfterMs);
      };
    },
    elevenlabs: (ws, tell) => {
      const model = asked.at(-1)!.query.get("model_id");
      if (!takes(SCRIBE_LANGUAGES, asked.at(-1)!.query.get("language_code")) || !["scribe_v2_realtime", "scribe_v3_live"].includes(model) || listedButRefused.has(model)) {
        tell({ message_type: "invalid_request", error: "unknown language_code or model_id" });
        ws.close(1008);
        return () => {};
      }
      const ear = new Ear(next, (text, settled) => tell({ message_type: settled ? "committed_transcript" : "partial_transcript", text }));
      tell({ message_type: "session_started", session_id: "s1", config: {} });
      return (data) => {
        const { message_type, audio_base_64, commit } = JSON.parse(String(data));
        if (message_type !== "input_audio_chunk") return tell({ message_type: "input_error", error: "unknown message" });
        ear.hear(Buffer.from(audio_base_64, "base64"));
        if (commit) tell({ message_type: standIn.elevenLabsEndsWith, text: "" });
      };
    },
    assemblyai: (ws, tell) => {
      let turn_order = 0;
      if (!takes(ASSEMBLYAI_LANGUAGES, JSON.parse(asked.at(-1)!.query.get("language_codes") ?? "[]"))) {
        tell({ type: "Error", error_code: 3006, error: "Invalid language_codes" });
        ws.close(3006);
        return () => {};
      }
      const ear = new Ear(next, (transcript, end_of_turn) => tell({ type: "Turn", turn_order: end_of_turn ? turn_order++ : turn_order, transcript, end_of_turn }));
      tell({ type: "Begin", id: "s1" });
      return (data, binary) => {
        if (binary) {
          const ms = data.length / 32;
          if (ms >= 20 && ms <= 1_000) return ear.hear(data);
          tell({ type: "Error", error_code: 3007, error: "Input Duration Error" });
          return ws.close(3007);
        }
        if (JSON.parse(String(data)).type !== "Terminate") return;
        ear.settle();
        tell({ type: "Termination" });
        ws.close(1000);
      };
    },
    openai: (_ws, tell) => {
      let item = 0;
      tell({ type: "session.created" });
      const ear = new Ear(next, (delta, settled) => { if (!settled) tell({ type: "conversation.item.input_audio_transcription.delta", item_id: `item_${item}`, delta }); });
      let spoken = "";
      return (data) => {
        const message = JSON.parse(String(data));
        if (message.type === "session.update") {
          const { model, languages, language, keywords, delay } = message.session.audio.input.transcription;
          const whisper = model === "gpt-realtime-whisper";
          if (listedButRefused.has(model) || !["gpt-live-transcribe", "gpt-transcribe", "gpt-realtime-whisper"].includes(model)) return tell({ type: "error", error: { type: "invalid_request_error", code: "invalid_model" } });
          if (whisper ? languages || keywords : language || (delay && model === "gpt-transcribe")) return tell({ type: "error", error: { code: "invalid_value" } });
          const open = message.session.type === "transcription" && message.session.audio.input.format.rate === 24_000 && message.session.audio.input.turn_detection === null && takes(ISO_639_1, languages ?? language);
          asked.at(-1)!.session = message.session;
          return tell(open ? { type: "session.updated" } : { type: "error", error: { code: "invalid_value" } });
        }
        if (message.type === "input_audio_buffer.append") {
          spoken ||= script[0] ?? "";
          return ear.hear(Buffer.from(message.audio, "base64"));
        }
        if (message.type !== "input_audio_buffer.commit") return;
        const item_id = `item_${item++}`, transcript = spoken;
        spoken = "";
        tell({ type: "input_audio_buffer.committed", item_id });
        tell({ type: "conversation.item.input_audio_transcription.completed", item_id, transcript });
      };
    },
  };

  const keyIn = ({ headers }: IncomingMessage) => String(headers["xi-api-key"] ?? headers["api-subscription-key"] ?? headers.authorization ?? "").replace(/^(Bearer|Token) /, "");
  const statusFor = (key: string) => key === STAND_IN_KEYS.good ? 200 : key === STAND_IN_KEYS.empty ? 402 : 401;

  const wordsOfWav16kMono = async (request: IncomingMessage, languages: readonly string[] = []): Promise<string | null> => {
    const form = await new Response(request as never, { headers: { "content-type": String(request.headers["content-type"]) } }).formData();
    const { file, ...fields } = Object.fromEntries(form) as { file: File } & Record<string, string>;
    const wav = Buffer.from(await file.arrayBuffer());
    asked.push(fields);
    return takes(languages, fields.language ?? fields.language_code) && wav.toString("ascii", 0, 4) === "RIFF" && wav.readUInt32LE(24) === 16_000 ? loud(wav.subarray(44)) ? next() : "" : null;
  };
  const recordings = new Map<string, string>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), [, service, ...rest] = url.pathname.split("/"), path = `/${rest.join("/")}`;
    const status = statusFor(keyIn(request));
    if (status === 401 && service === "sarvam") return answer(response, 403, { error: { code: "invalid_api_key_error" } });
    if (status !== 200) return answer(response, status);
    if (service === "sarvam" && path.startsWith("/speech-to-text/job/v1/")) return answer(response, 400, { error: { code: "invalid_request_error" } });
    if (path === "/models" && standIn.deepgramListsModels === "never-answers") return;
    if (path === "/models" && service === "deepgram") return standIn.deepgramListsModels ? answer(response, 200, { stt: DEEPGRAM_MODELS, tts: [] }) : answer(response, 503);
    if (path === "/models") return answer(response, 200, { data: [] });
    void (async () => {
      if (path === "/audio/transcriptions" || (service === "sarvam" && path === "/speech-to-text")) {
        const words = await wordsOfWav16kMono(request, RECORDING_LANGUAGES[service!]);
        return words === null ? answer(response, 400) : answer(response, 200, service === "sarvam" ? { transcript: words } : { text: words });
      }
      if (service !== "soniox") return answer(response, 404);
      const [, shelf, id = ""] = path.split("/");
      if (request.method === "POST" && shelf === "files") {
        const words = await wordsOfWav16kMono(request), made = `file_${recordings.size + 1}`;
        if (words === null) return answer(response, 400);
        recordings.set(made, words);
        kept.add(made);
        return answer(response, 201, { id: made });
      }
      if (request.method === "POST" && shelf === "transcriptions") {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk as Buffer);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")), { file_id } = body, made = file_id.replace("file", "words");
        asked.push(body);
        if (!takes(SONIOX_LANGUAGES, body.language_hints)) return answer(response, 400);
        recordings.set(made, recordings.get(file_id)!);
        kept.add(made);
        return answer(response, 201, { id: made, status: "queued" });
      }
      if (request.method === "DELETE") return answer(response, kept.delete(id) ? 200 : 404);
      return answer(response, 200, path.endsWith("/transcript") ? { text: recordings.get(id) } : { id, status: "completed" });
    })().catch(() => answer(response, 500));
  });

  const sockets = new WebSocketServer({ noServer: true });
  const standIn: DictationStandIn = {
    url: "", script, asked, kept, listedButRefused, deepgramListsModels: true, mute: false, elevenLabsEndsWith: "committed_transcript", lastWordsAfterMs: 0,
    get open() { return sockets.clients.size; },
    drop: () => { for (const ws of sockets.clients) ws.terminate(); },
    stop: async () => {
      standIn.drop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), service = url.pathname.slice(1) as DictationServiceId, speak = live[service];
    const model = url.searchParams.get("model") ?? "", allowed = statusFor(keyIn(request));
    const known = service !== "deepgram" || (!listedButRefused.has(model) && takes(LISTENS_TO.get(model) ?? [], url.searchParams.get("language")) && (model.startsWith("nova-3") || !url.searchParams.has("keyterm")));
    const status = !speak ? 404 : allowed === 200 && !known ? 400 : allowed;
    if (status !== 200 && service !== "assemblyai") {
      // developers.deepgram.com/docs/errors, read 2026-12-26.
      const said = status === 400 ? "dg-error: Bad Request: No such model/language/tier combination found.\r\n" : "";
      socket.end(`HTTP/1.1 ${status} Refused\r\n${said}connection: close\r\ncontent-length: 0\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      // AssemblyAI answers every key with an open socket, and says over it what is wrong.
      if (status !== 200) {
        const error = `Unauthorized Connection: ${status === 402 ? "Insufficient funds" : "Invalid API key"}`;
        ws.send(JSON.stringify({ type: "Error", error_code: 1008, error }));
        return ws.close(1008, error);
      }
      asked.push({ service, query: url.searchParams });
      const receive = speak!(ws, (message) => { if (!standIn.mute && ws.readyState === ws.OPEN) ws.send(JSON.stringify(message)); });
      ws.on("message", (data, binary) => receive(data as Buffer, binary));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  standIn.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return standIn;
}
