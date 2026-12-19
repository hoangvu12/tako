// The managed cloud's providers are never named in what the app ships (src, electron, shared, server, apps/mobile), in the
// README or in the language packs; this file is the place that names them.
export const PROVIDER_WORDS = ["InstaBox"] as const;
export const PROVIDER_WORD = PROVIDER_WORDS[0];
export const PROVIDER_NAME = new RegExp(PROVIDER_WORDS.join("|"), "i");
export const SHIPPED_PATHS = ["src", "electron", "shared", "server", "apps/mobile", "README.md"] as const;
