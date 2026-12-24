// The app's language packs (apps/web/src/locales/*.json) hold every screen's words, about 13 MB. The server reads only the lines
// it writes itself, the "server." keys (apps/server/server-lines.ts), and the names of the app's places and settings, which bots tell
// people (packages/shared/app-places.ts, app-settings-list.ts), so the server's bundles carry only those.
import { readFileSync } from "node:fs";

import { ACTION_LABEL_KEYS } from "../apps/server/action-catalog/labels.ts";
import { PLACE_LABELS } from "../packages/shared/app-places.ts";
import { SETTING_LABELS } from "../packages/shared/app-settings-list.ts";

export const SERVER_KEY_PREFIX = "server.";
const PACK = /[\\/]src[\\/]locales[\\/][a-z0-9-]+\.json$/;

export function serverLinesOnly(pack) {
  return Object.fromEntries(Object.entries(pack).filter(([key]) => key.startsWith(SERVER_KEY_PREFIX) || PLACE_LABELS.has(key) || SETTING_LABELS.has(key) || ACTION_LABEL_KEYS.has(key)));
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
