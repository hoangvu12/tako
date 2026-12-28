import type { ModelFile } from "../local-voice/models.ts";
import { SPEAKING_PROGRAM, SPEAKING_PROGRAM_FILES } from "../local-voice/phonon-files.ts";
import { LOCAL_MODELS } from "../local-voice/shelf.ts";

const phononRunsHereToo = () => { if (!SPEAKING_PROGRAM_FILES.length) (SPEAKING_PROGRAM_FILES as ModelFile[]).push({ path: SPEAKING_PROGRAM, url: "", bytes: 1, sha256: "" }); };
phononRunsHereToo();
for (const file of LOCAL_MODELS.flatMap(({ files, needs }) => [...files, ...needs.flat()])) file.url = `${process.env.TAKO_TEST_VOICE_FILES!}/${file.path}`;
process.env.NODE_OPTIONS = `--import ${new URL("../voice/stand-in/voice-worker-without-models.ts", import.meta.url).href}`;
await import("../index.ts");
