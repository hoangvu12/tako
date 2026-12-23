import { setFlagsFromString } from "node:v8";

/** V8 13.6, which Node 24 has, can end the process when two threads free the same WebAssembly code: https://github.com/nodejs/node/issues/66366 */
if (process.versions.v8.startsWith("13.6.")) setFlagsFromString("--no-wasm-code-gc");
