import type { CopyingModelId } from "./own-voices.ts";

export interface VoiceLicence {
  lines: readonly string[];
  links: ReadonlyArray<{ name: string; url: string }>;
}

const CREDIT_4 = { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" };

const POKKA: VoiceLicence = {
  lines: ["Pokka, licensed under Apache 2.0. It contains Mimi by Kyutai (CC BY 4.0). The ready-made voices come from public recordings; their makers are named in the list."],
  links: [
    { name: "Makers of the voices", url: "https://github.com/bgub/pokka/blob/main/docs/voice-attribution.md" },
    { name: "Mimi", url: "https://huggingface.co/kyutai/mimi" },
    CREDIT_4,
  ],
};

/** Shown word for word and never translated: section 1.b.i of the Boson Higgs Audio 2 Community License prescribes the third line of Reverb-TTS, "All Right Reserved" included. */
export const VOICE_LICENCES: Readonly<Record<CopyingModelId, VoiceLicence>> = {
  neutts: {
    lines: [
      "NeuTTS Mini 1 by Neuphonic, under the NeuTTS Open License 1.1. Commercial use is free below $1 million revenue a year.",
      "The ready-made voices come from recordings of Google FLEURS and of the CSTR VCTK Corpus (University of Edinburgh), licensed under CC BY 4.0 and changed by Neuphonic.",
    ],
    links: [{ name: "NeuTTS Open License 1.1", url: "https://github.com/hoangvu12/tako-voices/releases/download/neutts-mini-1/LICENSE" }, CREDIT_4],
  },
  "pokka-mini": POKKA,
  pokka: POKKA,
  reverb: {
    lines: [
      "Not for commercial use.",
      "Reverb-TTS by Software Mansion, licensed under CC BY-NC 4.0.",
      "Built with Higgs Materials licensed from Boson AI USA, Inc., Copyright Boson AI USA, Inc., All Rights Reserved and Meta Llama 3 licensed under the Meta Llama 3 Community License, Copyright Meta Platforms, Inc., All Right Reserved",
    ],
    links: [
      { name: "CC BY-NC 4.0", url: "https://creativecommons.org/licenses/by-nc/4.0/" },
      { name: "Boson Higgs Audio 2 Community License", url: "https://huggingface.co/bosonai/higgs-audio-v2-tokenizer/blob/main/LICENSE" },
      { name: "Meta Llama 3 Community License", url: "https://llama.meta.com/llama3/license/" },
    ],
  },
};
