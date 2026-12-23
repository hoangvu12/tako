import { withLegacyHeaders } from "./legacy-names.mjs";

/** A server never counts a request with this header as the person using it. */
export const BACKGROUND_HEADERS = Object.freeze(withLegacyHeaders({ "x-dusk-background": "1" }));
export const PROVIDER_PAUSE_PAGE = /sandbox offline|only a sandbox that paused itself/i;
export const providerPausePage = text => typeof text === "string" && PROVIDER_PAUSE_PAGE.test(text.slice(0, 2000));
