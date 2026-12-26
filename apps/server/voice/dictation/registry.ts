import { onThisComputer } from "../registry.ts";
import { createAssemblyAiDictation } from "./assemblyai.ts";
import type { DictationService } from "./contract.ts";
import { createDeepgramDictation } from "./deepgram.ts";
import { createElevenLabsDictation } from "./elevenlabs.ts";
import { createOpenAiDictation } from "./openai.ts";
import { createPieceDictation } from "./pieces.ts";
import { local, openAiStyle, sarvam, soniox, type LocalHearing } from "./transcribers.ts";

const OWN_SERVER_MODEL = "whisper-1";

export function createDictationServices({ ownServer, hearing, env = process.env }: {
  ownServer(): { url: string; model: string };
  hearing: LocalHearing;
  env?: NodeJS.ProcessEnv;
}): readonly DictationService[] {
  const standIn = onThisComputer(env.TAKO_DICTATION_API, "http");
  const http = (id: string, address: string) => standIn ? `${standIn}/${id}` : address;
  const socket = (id: string, address: string) => standIn ? `${standIn.replace("http", "ws")}/${id}` : address;
  return [
    createDeepgramDictation({ listenUrl: socket("deepgram", "wss://api.deepgram.com/v1/listen"), apiUrl: http("deepgram", "https://api.deepgram.com/v1") }),
    createElevenLabsDictation(socket("elevenlabs", "wss://api.elevenlabs.io/v1/speech-to-text/realtime")),
    createOpenAiDictation(socket("openai", "wss://api.openai.com/v1/realtime?intent=transcription")),
    createPieceDictation("groq", openAiStyle(() => ({ url: http("groq", "https://api.groq.com/openai/v1"), model: "whisper-large-v3-turbo" })), true),
    createAssemblyAiDictation(socket("assemblyai", "wss://streaming.assemblyai.com/v3/ws")),
    createPieceDictation("sarvam", sarvam(http("sarvam", "https://api.sarvam.ai"))),
    createPieceDictation("soniox", soniox(http("soniox", "https://api.soniox.com/v1"))),
    createPieceDictation("own-server", openAiStyle(() => {
      const { url, model } = ownServer();
      return { url, model: model || OWN_SERVER_MODEL };
    }), true),
    createPieceDictation("local", local(hearing)),
  ];
}
