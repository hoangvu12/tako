import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { WebSocketServer, type WebSocket } from "ws";

export type Trouble = "none" | "listens-everywhere" | "ends-at-start" | "never-ready" | "holds-the-rest" | "ends-while-speaking" | "fails-while-speaking";

export type Told =
  | { type: "started"; pid: number; port: number; env: string[] }
  | { type: "opened" }
  | { type: "asked"; voice: string; text: string }
  | { type: "closed" };

const SAMPLES_IN_A_PIECE = 1_920, MOST_CHARACTERS = 4_096;
const MODEL_FILES = ["model.q8.gguf", "config.json", "tokenizer.json", "default-voice.safetensors"];

export const piecesFor = (text: string): Buffer[] =>
  Array.from({ length: 3 }, (_, piece) => Buffer.from(Int16Array.from({ length: SAMPLES_IN_A_PIECE }, (_sample, at) => text.charCodeAt((piece + at) % text.length) * (at % 97)).buffer));

function speakingProgram(): void {
  const { values } = parseArgs({ options: {
    tells: { type: "string" },
    trouble: { type: "string", default: "none" },
    addr: { type: "string", default: "0.0.0.0:8080" },
    "tts-model": { type: "string" },
    "voice-catalog": { type: "string" },
    "tts-quant": { type: "string" },
    lang: { type: "string" },
    "max-concurrent-requests": { type: "string", default: "1" },
    "ends-with-stdin": { type: "boolean", default: false },
  } });
  const trouble = values.trouble as Trouble, model = values["tts-model"], catalog = values["voice-catalog"];
  const tell = (told: Told) => { if (values.tells) appendFileSync(values.tells, `${JSON.stringify(told)}\n`); };
  if (values["ends-with-stdin"]) process.stdin.on("end", () => process.exit(0)).resume();
  const [host, port] = values.addr.split(":") as [string, string];
  if (trouble === "ends-at-start") process.exit(1);
  if (!values.lang || !model || !MODEL_FILES.every((file) => existsSync(path.join(model, file)))) throw new Error("no model to serve");
  if (catalog === undefined) throw new Error("the real program would fetch its voices from the internet");
  const voices = catalog ? readFileSync(path.join(catalog, "voices.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter(({ filename }) => existsSync(path.join(catalog, filename))).map(({ voice_id }) => voice_id as string) : [];

  let open = 0;
  const sockets = new WebSocketServer({ noServer: true });
  const server = createServer((_request, response) => response.writeHead(404).end());
  server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/speech/tts") return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    if (open >= Number(values["max-concurrent-requests"])) return socket.end("HTTP/1.1 429 Too Many Requests\r\n\r\n");
    sockets.handleUpgrade(request, socket, head, serve);
  });

  function serve(line: WebSocket): void {
    let voice: string | null = null, text = "", isGone = false;
    const say = (message: object) => line.send(JSON.stringify(message));
    const refuse = (code: number, message: string) => say({ type: "error", code, message });
    open += 1;
    tell({ type: "opened" });
    line.on("close", () => { open -= 1; isGone = true; tell({ type: "closed" }); });

    const speak = async (flushId: number): Promise<void> => {
      const said = text;
      text = "";
      tell({ type: "asked", voice: voice!, text: said });
      for (const [at, piece] of piecesFor(said).entries()) {
        if (at === 1) {
          if (trouble === "ends-while-speaking") process.exit(1);
          if (trouble === "fails-while-speaking") {
            refuse(500, `generation failed: ${said}`);
            break;
          }
          if (trouble === "holds-the-rest") await new Promise(() => {});
        }
        if (isGone) return;
        say({ type: "audio", audio: piece.toString("base64"), start_s: at * 0.08, stop_s: (at + 1) * 0.08, stream_id: 0 });
        await new Promise((resolve) => setImmediate(resolve));
      }
      say({ type: "flushed", flush_id: flushId });
    };

    let answered: Promise<void> | void;
    line.on("message", (data) => { answered = Promise.resolve(answered).then(() => hear(JSON.parse(String(data)))); });
    function hear(message: Record<string, any>): Promise<void> | void {
      if (message.type === "setup") {
        if (message.output_format !== "pcm") return refuse(400, "unknown format");
        if (message.voice_id && !voices.includes(message.voice_id)) return refuse(404, "unknown voice_id");
        voice = message.voice_id ?? "";
        return say({ type: "ready", model_name: "phonon", sample_rate: 24_000, frame_size: SAMPLES_IN_A_PIECE });
      }
      if (voice === null) return refuse(400, "expected setup as first message");
      if (message.type === "text") {
        if (text.length + message.text.length > MOST_CHARACTERS) return refuse(400, "pending text exceeds the limit; flush first");
        text += message.text;
      }
      if (message.type === "flush") return speak(message.flush_id);
    }
  }

  tell({ type: "started", pid: process.pid, port: Number(port), env: Object.keys(process.env) });
  if (trouble === "never-ready") setInterval(() => {}, 60_000);
  else server.listen(Number(port), trouble === "listens-everywhere" ? "0.0.0.0" : host, () => console.log("INFO listening"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) speakingProgram();
