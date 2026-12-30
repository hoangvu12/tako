import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Voice } from "../../../../packages/shared/voice-services.ts";
import { POKKA_PROGRAM } from "../../local-voice/pokka-files.ts";
import { POKKA, POKKA_MINI, type LocalShelf } from "../../local-voice/shelf.ts";
import { baseLanguage } from "../languages.ts";
import { startPiped } from "./piped-program.ts";
import { createPipedVoice, type OwnVoicesFor, type PipedVoice } from "./piped-voice.ts";
import type { RunsOnChoice } from "./runs-on.ts";

interface Catalog {
  default_by_lang: Readonly<Record<string, string>>;
  voices: readonly { id: string; name: string; lang: string; preset_file: string }[];
}

const withoutItsSource = (name: string) => name.replace(/ \([^()]*\)$/, "").replace(" — ", ", ");

async function catalogIn(folder: string): Promise<{ usual: Catalog["default_by_lang"]; voices: readonly Voice[] }> {
  const voices = path.join(folder, "voices"), { default_by_lang: usual, voices: listed } = JSON.parse(await readFile(path.join(voices, "voices.json"), "utf8")) as Catalog;
  return { usual, voices: listed.filter(({ preset_file }) => existsSync(path.join(voices, preset_file))).map(({ id, name, lang }) => ({ id, name: withoutItsSource(name), languages: [lang] })) };
}

function pokka(model: typeof POKKA, folder: string, { shelf, own, runsOn, log }: { shelf: Pick<LocalShelf, "file" | "bytesLeft">; own: OwnVoicesFor; runsOn: RunsOnChoice; log(line: string): void }): PipedVoice {
  const files = shelf.file(folder), catalog = () => catalogIn(files);
  return createPipedVoice({
    model, voiceList: model.id as "pokka" | "pokka-mini", runsOn, shelf, own, log,
    voices: () => catalog().then(({ voices }) => voices, () => []),
    start: (on) => startPiped([shelf.file(POKKA_PROGRAM), files, on === "gpu" ? "auto" : "cpu"], { name: model.name, log }),
    async toSay(part, { voice, language }, mine) {
      const spoken = baseLanguage(language);
      if (mine) return [spoken, mine.file, part];
      const { usual, voices } = await catalog();
      return [spoken, voices.some(({ id }) => id === voice) ? voice : usual[spoken]!, part];
    },
  });
}

type Needs = Parameters<typeof pokka>[2];
export const pokkaMiniOn = (needs: Needs) => pokka(POKKA_MINI, "pokka/pokka-mini-q8", needs);
export const pokkaOn = (needs: Needs) => pokka(POKKA, "pokka/pokka-q8", needs);
