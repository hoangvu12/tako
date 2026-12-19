export const ELEVENLABS_API_DEFAULT = "https://api.elevenlabs.io/v1";

export interface ServiceCredential {
  token: string;
  /** The only base URL this token is ever sent to. */
  api: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export const elevenLabsProviderApi = (env: NodeJS.ProcessEnv = process.env): string =>
  env.DUSK_ELEVENLABS_API || ELEVENLABS_API_DEFAULT;

export function voiceCredential(own: string | undefined, env: NodeJS.ProcessEnv = process.env): ServiceCredential | null {
  return own ? { token: own, api: elevenLabsProviderApi(env) } : null;
}

export const TREG_API_DEFAULT = "https://treg.to";
/** Security: the person's treg key goes only to treg (https), or to a loopback stand-in in development and tests. */
export function tregProviderApi(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.DUSK_TREG_URL?.trim().replace(/\/+$/, "");
  if (!configured) return TREG_API_DEFAULT;
  try {
    const parsed = new URL(configured);
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname)) ? configured : TREG_API_DEFAULT;
  } catch {
    return TREG_API_DEFAULT;
  }
}

/** The X and research tools' credential: the person's own treg key, sent straight to treg; null without one, and then
 * no bot is shown the tools. */
export function researchCredential(ownKey: string | undefined, env: NodeJS.ProcessEnv = process.env): ServiceCredential | null {
  const own = ownKey?.trim();
  return own ? { token: own, api: tregProviderApi(env) } : null;
}
