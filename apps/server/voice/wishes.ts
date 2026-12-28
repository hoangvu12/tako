const MAX_CHARS = 500;

export interface Wishes {
  words: string;
  isQuietWhileWorking: boolean;
}

export const KEEP_WISHES = {
  name: "keep_wishes",
  description: "Keep what the user wishes for the call itself, such as less talk, shorter answers or another language, and whether you may talk while you work. It holds until the call ends or the user takes it back. Call it as soon as they say it, and again when it changes. Not for work.",
  parameters: {
    type: "object",
    properties: {
      wishes: { type: "string", description: "Every wish that holds from now on, the earlier ones too, in a few words each. Empty when the user took them all back." },
      while_working: { type: "string", enum: ["talk", "quiet"], description: "quiet when the user wants no talk while you work, else talk." },
    },
    required: ["wishes", "while_working"],
  },
} as const;

export const howToKeepWishes = (canKeep: boolean): string =>
  `What the user wishes for the call itself, such as less talk, shorter answers or another language, holds until the call ends or they take it back, and goes before every other rule on when and how you speak.${canKeep ? ` Call the function ${KEEP_WISHES.name} with it at once.` : ""} It is no work, so never delegate it.`;

export function wishesIn({ wishes, while_working }: { wishes?: unknown; while_working?: unknown }): Wishes | null {
  const words = typeof wishes === "string" ? wishes.trim().slice(0, MAX_CHARS) : "", isQuietWhileWorking = while_working === "quiet";
  return words || isQuietWhileWorking ? { words, isQuietWhileWorking } : null;
}

export const wishesNow = (wishes: Wishes | null): string => wishes ? [
  "What the user wishes for this call holds now, and goes before every other rule on when and how you speak.",
  ...(wishes.words ? [`Their wishes: "${wishes.words}"`] : []),
  ...(wishes.isQuietWhileWorking ? ["While you work, speak only to answer the user, to ask what your work needs, or to tell a result."] : []),
].join(" ") : "The user took back every wish for this call. None of them holds any more.";

export const wishesTaken = (wishes: Wishes | null): string => `${wishesNow(wishes)} Go on with what else the user asked for just now. If that is nothing, one or two words are enough.`;
