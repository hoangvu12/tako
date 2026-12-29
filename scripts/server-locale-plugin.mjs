import { readFileSync } from "node:fs";

import { isServerLineKey } from "../apps/server/server-line-keys.ts";

const PACK = /[\\/]src[\\/]locales[\\/][a-z0-9-]+\.json$/;

export function serverLinesOnly(pack) {
  return Object.fromEntries(Object.entries(pack).filter(([key]) => isServerLineKey(key)));
}

export const serverLocalePlugin = {
  name: "server-locale",
  setup(build) {
    build.onLoad({ filter: PACK }, (args) => ({
      contents: JSON.stringify(serverLinesOnly(JSON.parse(readFileSync(args.path, "utf8")))),
      loader: "json",
    }));
  },
};
