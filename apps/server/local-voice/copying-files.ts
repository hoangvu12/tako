// Licenses: tako-sound with symphonia (MPL-2.0) and libopus (BSD-3-Clause); tako-speech with TinyASR GPL-3.0-or-later, its source
// published beside it. The licence texts of everything inside come with each program.
import type { ModelFile } from "./models.ts";

const PUBLISHED = "https://github.com/hoangvu12/tako/releases/download/voice-programs";
const FOLDER = "copying", SUFFIX = process.platform === "win32" ? ".exe" : "";
export const SOUND_PROGRAM = `${FOLDER}/tako-sound${SUFFIX}`, SPEECH_PROGRAM = `${FOLDER}/tako-speech${SUFFIX}`;

interface Published { bytes: number; sha256: string; unzippedBytes: number; licences: { bytes: number; sha256: string } }

const program = (name: string, system: string, place: string, { bytes, sha256, unzippedBytes, licences }: Published): readonly ModelFile[] => [
  { path: `${place}.gz`, url: `${PUBLISHED}/${name}-${system}${SUFFIX}.gz`, bytes, sha256, unzipsTo: { path: place, bytes: unzippedBytes, isProgram: true } },
  { path: `${FOLDER}/${name}-LICENSES.txt`, url: `${PUBLISHED}/${name}-${system}-LICENSES.txt`, ...licences },
];

const SOUND_LICENCES = { bytes: 87610, sha256: "ef020541497fcad46348871bfcd3e2ff54db5117aa0a9d5819dc6c41939e7853" };
const SOUND: Readonly<Record<string, Published>> = {
  "darwin-arm64": { bytes: 1139477, sha256: "4978f429ec62efd6bff8c83f85509547afcf6ea406ef7b65e163ad194c78a79a", unzippedBytes: 2425856, licences: SOUND_LICENCES },
  "linux-x64": { bytes: 1489652, sha256: "7683d5b5954242a6824ee99a0d29296fb5686d7ebf87c923cea4bdb0cbccb603", unzippedBytes: 3240024, licences: SOUND_LICENCES },
  "win32-x64": { bytes: 1483980, sha256: "c434ec49d5d9742ed0e4d6e9188d4d29be3836ce77c539e9e453d540b1202631", unzippedBytes: 3334144, licences: SOUND_LICENCES },
};
const SPEECH_LICENCES = { bytes: 35668, sha256: "a48b32aeee9bf8afd01a05794fb8725ee0e1d88cf2c06535e1a9c2369b50d483" };
const SPEECH: Readonly<Record<string, Published>> = {
  "darwin-arm64": { bytes: 290426, sha256: "12000900f8728b77e42a2b195716fa631c559c2d1bcd67bcfdf6c80752923583", unzippedBytes: 593712, licences: SPEECH_LICENCES },
  "linux-x64": { bytes: 367793, sha256: "99d9f57c4b1635d90642aecbf260b87f6502bda963c79ea15ccd5438f6606d5d", unzippedBytes: 786760, licences: SPEECH_LICENCES },
  "win32-x64": { bytes: 330492, sha256: "a02e25a5336338bab5e8dcaf9cfdf619b69b8ab7e567580143208f2ca60c6bff", unzippedBytes: 690688, licences: SPEECH_LICENCES },
};

const system = `${process.platform}-${process.arch}`, sound = SOUND[system], speech = SPEECH[system];
export const COPYING_PROGRAM_FILES: readonly ModelFile[] = sound && speech ? [...program("sound-1", system, SOUND_PROGRAM, sound), ...program("speech-1", system, SPEECH_PROGRAM, speech)] : [];
