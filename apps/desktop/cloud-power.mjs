import { withLegacyHeaders } from "./legacy-names.mjs";

export const BACKGROUND_HEADERS = Object.freeze(withLegacyHeaders({ "x-dusk-background": "1" }));
