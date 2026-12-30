import { flushCompileCache } from "node:module";

setInterval(flushCompileCache, 1_000).unref();
