import { join } from "node:path";

import { MODEL_FILES, type ModelFile } from "../local-voice/models.ts";
import { PEEL_PROGRAM_FILES } from "../local-voice/peel-files.ts";
import { SPEAKING_PROGRAM_FILES } from "../local-voice/phonon-files.ts";
import { HEARING_PROGRAM_FILES } from "../local-voice/tinyasr-files.ts";
import { servedAsStandIn } from "../voice/stand-in/voice-files.ts";

for (const file of MODEL_FILES) Object.assign(file, servedAsStandIn(file.path, process.env.TAKO_TEST_VOICE_FILES!));
const runOnlyMoonshineAndKokoro = () => { for (const programs of [HEARING_PROGRAM_FILES, PEEL_PROGRAM_FILES, SPEAKING_PROGRAM_FILES]) (programs as ModelFile[]).length = 0; };
runOnlyMoonshineAndKokoro();
process.env.TAKO_VOICE_MODELS_DIR = join(process.env.TAKO_DATA_DIR!, "voice-models");
process.env.NODE_OPTIONS = `--import ${new URL("../voice/stand-in/voice-worker-without-models.ts", import.meta.url).href}`;
await import("../index.ts");
