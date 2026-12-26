const LONGEST_NAME = 40;
const WHISPER_PROMPT_CHARS = 600;

export function namesToHear(names: ReadonlyArray<string | undefined>): string[] {
  const chosen: string[] = [];
  let chars = 0;
  for (const raw of names) {
    const name = raw?.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
    if (!name || name.length > LONGEST_NAME || chosen.includes(name)) continue;
    if ((chars += name.length + 2) > WHISPER_PROMPT_CHARS) break;
    chosen.push(name);
  }
  return chosen;
}
