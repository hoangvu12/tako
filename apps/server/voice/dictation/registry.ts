import { LocalShelf, PEEL, TINYASR_ID } from "../../local-voice/shelf.ts";
import { onThisComputer } from "../registry.ts";
import { createAssemblyAiDictation } from "./assemblyai.ts";
import type { DictationService } from "./contract.ts";
import { createDeepgramDictation } from "./deepgram.ts";
import { createElevenLabsDictation } from "./elevenlabs.ts";
import { createOpenAiDictation } from "./openai.ts";
import { createPieceDictation } from "./pieces.ts";
import { createTinyAsrDictation } from "./tinyasr.ts";
import { GROQ_HEARING, loadsLocal, local, openAiStyle, openAiStyleKey, SARVAM_HEARING, sarvam, sarvamKey, SONIOX_HEARING, soniox, sonioxKey, type LocalHearing } from "./transcribers.ts";

function onTheComputer({ engine, peel, shelf = new LocalShelf() }: LocalHearing): DictationService {
  const moonshine = createPieceDictation("local", local(engine), { tryOut: loadsLocal(engine) }), peelListen = createPieceDictation("local", local(peel), { tryOut: loadsLocal(peel), takesVocabulary: true }), tinyAsr = createTinyAsrDictation({ shelf });
  const withModel = (picked: string | undefined) => picked === TINYASR_ID ? tinyAsr : picked === PEEL.id ? peelListen : moonshine;
  return { ...moonshine, withModel, takesVocabulary: (picked) => withModel(picked).takesVocabulary(picked), open: (input, on, signal) => withModel(input.picked).open(input, on, signal) };
}

const OWN_SERVER_MODEL = "whisper-1";

interface OwnServer { url: string; model: string; key?: string }

const heardByOwnServer = ({ url, model, key }: OwnServer): DictationService =>
  createPieceDictation("own-server", openAiStyle({ url, key, model: model || OWN_SERVER_MODEL }), { tryOut: openAiStyleKey({ url, key }), takesVocabulary: true });

function createOwnServerDictation(ownServer: () => OwnServer): DictationService {
  const asSetNow = () => heardByOwnServer(ownServer());
  return { ...asSetNow(), asSetNow, open: (...take) => asSetNow().open(...take), tryOut: (...take) => asSetNow().tryOut!(...take) };
}

export function createDictationServices({ ownServer, hearing, env = process.env }: {
  ownServer(): OwnServer;
  hearing: LocalHearing;
  env?: NodeJS.ProcessEnv;
}): readonly DictationService[] {
  const standIn = onThisComputer(env.TAKO_DICTATION_API, "http");
  const http = (id: string, address: string) => standIn ? `${standIn}/${id}` : address;
  const socket = (id: string, address: string) => standIn ? `${standIn.replace("http", "ws")}/${id}` : address;
  const groq = http("groq", "https://api.groq.com/openai/v1"), sarvamAt = http("sarvam", "https://api.sarvam.ai"), sonioxAt = http("soniox", "https://api.soniox.com/v1");
  return [
    createDeepgramDictation({ listenUrl: socket("deepgram", "wss://api.deepgram.com/v1/listen"), apiUrl: http("deepgram", "https://api.deepgram.com/v1") }),
    createElevenLabsDictation(socket("elevenlabs", "wss://api.elevenlabs.io/v1/speech-to-text/realtime")),
    createOpenAiDictation(socket("openai", "wss://api.openai.com/v1/realtime?intent=transcription")),
    createPieceDictation("groq", openAiStyle({ url: groq, model: GROQ_HEARING.recommended.id }), { tryOut: openAiStyleKey({ url: groq }), takesVocabulary: true, models: GROQ_HEARING }),
    createAssemblyAiDictation(socket("assemblyai", "wss://streaming.assemblyai.com/v3/ws")),
    createPieceDictation("sarvam", sarvam(sarvamAt), { tryOut: sarvamKey(sarvamAt), models: SARVAM_HEARING }),
    createPieceDictation("soniox", soniox(sonioxAt), { tryOut: sonioxKey(sonioxAt), models: SONIOX_HEARING }),
    createOwnServerDictation(ownServer),
    onTheComputer(hearing),
  ];
}
