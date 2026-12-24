export const PROVIDER_WORDS = ["InstaBox"] as const;
export const PROVIDER_WORD = PROVIDER_WORDS[0];
export const PROVIDER_NAME = new RegExp(PROVIDER_WORDS.join("|"), "i");
export const SHIPPED_PATHS = ["apps/web/src", "apps/desktop", "packages/shared", "apps/server", "apps/mobile", "README.md"] as const;
