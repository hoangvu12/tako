import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";

import { NEUTTS_PROGRAM, NEUTTS_TEXT_DATA } from "../../local-voice/neutts-files.ts";
import { NEUTTS, type LocalShelf } from "../../local-voice/shelf.ts";
import { baseLanguage } from "../languages.ts";
import { startPiped } from "./piped-program.ts";
import { createPipedVoice, type OwnVoicesFor, type PipedVoice } from "./piped-voice.ts";
import { CPU_ONLY } from "./runs-on.ts";

const THREADS = 4;

type Catalog = Readonly<Record<string, { language: string; transcript: string }>>;

const nameOf = (id: string) => id[0]!.toUpperCase() + id.slice(1);

export function neuttsOn({ shelf, own, log }: { shelf: Pick<LocalShelf, "file" | "bytesLeft">; own: OwnVoicesFor; log(line: string): void }): PipedVoice {
  const model = shelf.file("neutts"), fileOf = (id: string) => path.join(model, "voices", `${id}.mtv`);
  const catalog = async () => Object.entries(JSON.parse(await readFile(path.join(model, "voices", "voices.json"), "utf8")) as Catalog)
    .filter(([id]) => existsSync(fileOf(id))).map(([id, { language, transcript }]) => ({ id, language, transcript }));
  return createPipedVoice({
    model: NEUTTS, voiceList: "neutts", runsOn: CPU_ONLY, shelf, own, log,
    voices: () => catalog().then((voices) => voices.map(({ id, language }) => ({ id, name: nameOf(id), languages: [language] })), () => []),
    start: () => startPiped([
      shelf.file(NEUTTS_PROGRAM), path.join(model, "neutts-backbone-q8_0.gguf"), path.join(model, "neutts-decoder-q8_0.gguf"),
      shelf.file(NEUTTS_TEXT_DATA), String(Math.min(THREADS, availableParallelism())),
    ], { name: NEUTTS.name, log }),
    async toSay(part, { voice, language }, mine) {
      const spoken = baseLanguage(language);
      if (mine) return [spoken, mine.file, mine.words, mine.language, part];
      const voices = await catalog();
      const speaker = voices.find(({ id }) => id === voice) ?? voices.find((one) => one.language === spoken) ?? voices[0]!;
      return [spoken, fileOf(speaker.id), speaker.transcript, speaker.language, part];
    },
  });
}
