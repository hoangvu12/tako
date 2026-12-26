import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stageNativeModules } from "./prepare-native-modules.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

await stageNativeModules({ root, targets: [{ platform: "win32", arch: "x64" }], sign: false });
