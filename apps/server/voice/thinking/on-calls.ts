const ANSWERS_WITH_AN_API_KEY = ["openai-compat", "grok", "mistral", "minimax", "cerebras", "groq", "greenference", "meta"];
const PROGRAMS_HELD_TO_THE_CALLS_FUNCTIONS = ["claudeAgent", "codex", "piAgent"];

const thinkOnCalls: ReadonlySet<string> = new Set([...ANSWERS_WITH_AN_API_KEY, ...PROGRAMS_HELD_TO_THE_CALLS_FUNCTIONS]);

export const thinksOnCalls = (driverKind: string): boolean => thinkOnCalls.has(driverKind);
