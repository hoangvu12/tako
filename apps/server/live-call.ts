import type { OpenCall } from "./voice/contract.ts";

export const LIVE_MODEL = "gpt-live-1";
const OPENAI_BASE = "https://api.openai.com";
export const DEFAULT_LIVE_VOICE = "marin";
export const MAX_SDP_BYTES = 64 * 1024;
/** The client's data channel is untrusted: it may only hang up; every append goes over the sideband. */
export const LIVE_DATA_CHANNEL = {
  allowed_client_events: ["session.close"],
  allowed_server_events: [
    { type: "session.started" },
    { type: "session.input_transcript.delta" },
    { type: "session.output_transcript.delta" },
    { type: "session.closed" },
    { type: "error" },
    { type: "info" },
  ],
};

/** Only a loopback http URL is accepted, read at call time. */
export function liveBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.TAKO_OPENAI_LIVE_URL?.trim() ?? "";
  return /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(override) ? override : OPENAI_BASE;
}

export const liveSessionsUrl = (env: NodeJS.ProcessEnv = process.env): string => `${liveBaseUrl(env)}/v1/live/sessions`;

export const liveAttachUrl = (sessionId: string, env: NodeJS.ProcessEnv = process.env): string =>
  `${liveBaseUrl(env).replace(/^http/, "ws")}/v1/live/sessions/${encodeURIComponent(sessionId)}/attach`;

const CREATE_TIMEOUT_MS = 20_000;

export class LiveSessionError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** OpenAI rejects an unknown voice name with a clear 400. */
export function liveVoice(voice: string | undefined): string {
  const name = voice?.trim().toLowerCase() ?? "";
  return /^[a-z]{2,40}$/.test(name) ? name : DEFAULT_LIVE_VOICE;
}

const said = ({ who, text }: OpenCall["history"][number]) => who === "person"
  ? { type: "message", role: "user", content: [{ type: "input_text", text }] }
  : { type: "message", role: "assistant", content: [{ type: "output_text", text }] };

export interface CreateLiveSessionInput {
  key: string;
  sdp: string;
  instructions: string;
  history: OpenCall["history"];
  voice?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** Errors carry a status and a message fit for the user: never the key, never the provider's raw body. */
export async function createLiveSession(input: CreateLiveSessionInput): Promise<{ sessionId: string; sdp: string }> {
  const key = input.key.trim();
  if (!key) throw new LiveSessionError("Add an OpenAI API key to use Live calls.", 409);
  if (!input.sdp.trim() || Buffer.byteLength(input.sdp) > MAX_SDP_BYTES) {
    throw new LiveSessionError("The call could not start: the connection offer was invalid.", 400);
  }
  const body = {
    session: {
      model: LIVE_MODEL,
      instructions: input.instructions,
      delegation: { type: "client" },
      audio: { output: { voice: liveVoice(input.voice) } },
      client: { data_channel: LIVE_DATA_CHANNEL },
      ...(input.history.length ? { input: input.history.map(said) } : {}),
    },
    transport: { type: "webrtc", sdp: input.sdp },
  };
  let response: Response;
  try {
    response = await (input.fetchImpl ?? fetch)(liveSessionsUrl(), {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(input.timeoutMs ?? CREATE_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new LiveSessionError(
      timedOut ? "OpenAI did not answer in time. Try the call again." : "Could not reach OpenAI. Check the internet connection.",
      502,
    );
  }
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as { error?: { param?: unknown } } | null;
    const param = typeof failure?.error?.param === "string" ? failure.error.param : undefined;
    throw new LiveSessionError(liveErrorMessage(response.status, param), response.status === 429 ? 429 : 502);
  }
  const payload = await response.json().catch(() => null) as { session?: { id?: unknown }; transport?: { sdp?: unknown } } | null;
  const sessionId = payload?.session?.id;
  const sdp = payload?.transport?.sdp;
  if (typeof sessionId !== "string" || typeof sdp !== "string" || !sdp.trim()) {
    throw new LiveSessionError("OpenAI returned an unexpected answer. Try the call again.", 502);
  }
  return { sessionId, sdp };
}

export function liveErrorMessage(status: number, param?: string): string {
  if (status === 400) {
    return param && /voice/i.test(param)
      ? "OpenAI rejected the voice for this call. Choose another voice."
      : `OpenAI rejected the call settings (HTTP 400${param ? `, ${param.replace(/[^\w.]/g, "").slice(0, 60)}` : ""}).`;
  }
  if (status === 401) return "OpenAI rejected the API key. Check the key for Live calls.";
  if (status === 403) return "This OpenAI project has no access to GPT-Live. Check the project's model access and billing.";
  if (status === 404) return "GPT-Live is not available for this OpenAI project.";
  if (status === 429) return "OpenAI is limiting Live sessions right now (rate limit or quota). Try again in a moment.";
  if (status >= 500) return "OpenAI had a problem starting the call. Try again in a moment.";
  return `OpenAI could not start the call (HTTP ${status}).`;
}
