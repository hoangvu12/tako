export const cleanedName = (name: string): string => name.normalize("NFC").replace(/[İı]/gu, "i").trim().replace(/\s+/gu, " ");

export const wholeWords = (...words: string[]): string => String.raw`(?<![\p{L}\p{N}])(?:${words.map(cleanedName).join("|")})(?![\p{L}\p{N}])`;
