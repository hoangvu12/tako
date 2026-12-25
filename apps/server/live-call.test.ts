import { describe, expect, it, vi } from "vite-plus/test";

import { createLiveSession, DEFAULT_LIVE_VOICE, LIVE_MODEL, liveAttachUrl, liveBaseUrl, liveErrorMessage, LiveSessionError, liveSessionsUrl, MAX_SDP_BYTES } from "./live-call.ts";

const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n";
const instructions = "Be Ada.";

function okFetch(answer = { session: { id: "live_123" }, transport: { type: "webrtc", sdp: "v=0 answer" } }) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(answer), { status: 201 }));
}

describe("createLiveSession", () => {
  it("creates a client-delegation session and returns only the answer", async () => {
    const fetchImpl = okFetch();
    const result = await createLiveSession({
      key: " sk-live-secret ",
      sdp: OFFER,
      instructions,
      history: [{ who: "person", text: "Check the release notes" }, { who: "bot", text: "Done: two fixes." }],
      voice: "cedar",
      fetchImpl,
    });
    expect(result).toEqual({ sessionId: "live_123", sdp: "v=0 answer" });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/live/sessions");
    expect(init).toBeDefined();
    expect((init!.headers as Record<string, string>).authorization).toBe("Bearer sk-live-secret");
    const body = JSON.parse(String(init?.body));
    expect(body.transport).toEqual({ type: "webrtc", sdp: OFFER });
    expect(body.session.model).toBe(LIVE_MODEL);
    expect(body.session.delegation).toEqual({ type: "client" });
    expect(body.session.audio).toEqual({ output: { voice: "cedar" } });
    expect(body.session.instructions).toBe(instructions);
    expect(body.session.input).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "Check the release notes" }] },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done: two fixes." }] },
    ]);
    expect(String(init?.body)).not.toContain("sk-live-secret");
  });

  it("falls back to the default voice and omits empty history", async () => {
    const fetchImpl = okFetch();
    await createLiveSession({ key: "k", sdp: OFFER, instructions, history: [], voice: "not a voice!", fetchImpl });
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body.session.audio.output.voice).toBe(DEFAULT_LIVE_VOICE);
    expect(body.session).not.toHaveProperty("input");
  });

  it("passes an unlisted but well-formed voice name through for OpenAI to judge", async () => {
    const fetchImpl = okFetch();
    await createLiveSession({ key: "k", sdp: OFFER, instructions, history: [], voice: " Sol ", fetchImpl });
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)).session.audio.output.voice).toBe("sol");
  });

  it("refuses without a key or with a bad offer before calling OpenAI", async () => {
    const fetchImpl = okFetch();
    await expect(createLiveSession({ key: " ", sdp: OFFER, instructions, history: [], fetchImpl })).rejects.toMatchObject({ status: 409 });
    await expect(createLiveSession({ key: "k", sdp: " ", instructions, history: [], fetchImpl })).rejects.toMatchObject({ status: 400 });
    await expect(createLiveSession({ key: "k", sdp: "x".repeat(MAX_SDP_BYTES + 1), instructions, history: [], fetchImpl })).rejects.toMatchObject({ status: 400 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("turns OpenAI refusals into plain messages without echoing the body", async () => {
    const refuse = (status: number) => vi.fn(async () => new Response(JSON.stringify({ error: { message: "sk-live-secret is invalid" } }), { status }));
    for (const [status, text, returned] of [[400, "rejected the call settings", 502], [401, "rejected the API key", 502], [403, "no access to GPT-Live", 502], [429, "limiting Live sessions", 429], [500, "had a problem", 502]] as const) {
      const error = await createLiveSession({ key: "sk-live-secret", sdp: OFFER, instructions, history: [], fetchImpl: refuse(status) }).catch((e) => e);
      expect(error).toBeInstanceOf(LiveSessionError);
      expect(error.status).toBe(returned);
      expect(error.message).toContain(text);
      expect(error.message).not.toContain("sk-live-secret");
    }
  });

  it("reports network failures and malformed answers", async () => {
    const offline = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await expect(createLiveSession({ key: "k", sdp: OFFER, instructions, history: [], fetchImpl: offline })).rejects.toMatchObject({ status: 502, message: expect.stringContaining("Could not reach OpenAI") });
    const odd = vi.fn(async () => new Response(JSON.stringify({ session: {} }), { status: 201 }));
    await expect(createLiveSession({ key: "k", sdp: OFFER, instructions, history: [], fetchImpl: odd })).rejects.toMatchObject({ status: 502, message: expect.stringContaining("unexpected answer") });
  });
});

describe("session config for the untrusted client", () => {
  it("lets the client data channel send only session.close and receive captions", async () => {
    const fetchImpl = okFetch();
    await createLiveSession({ key: "sk-test", sdp: "v=0\r\n", instructions, history: [], fetchImpl });
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body.session.client).toEqual({
      data_channel: {
        allowed_client_events: ["session.close"],
        allowed_server_events: [
          { type: "session.started" },
          { type: "session.input_transcript.delta" },
          { type: "session.output_transcript.delta" },
          { type: "session.closed" },
          { type: "error" },
          { type: "info" },
        ],
      },
    });
    expect(body.transport).toEqual({ type: "webrtc", sdp: "v=0\r\n" });
  });
});

describe("live URLs", () => {
  it("uses OpenAI unless a loopback test server is set", () => {
    expect(liveSessionsUrl({})).toBe("https://api.openai.com/v1/live/sessions");
    expect(liveAttachUrl("sess_1", {})).toBe("wss://api.openai.com/v1/live/sessions/sess_1/attach");
    const env = { TAKO_OPENAI_LIVE_URL: "http://127.0.0.1:4555" };
    expect(liveSessionsUrl(env)).toBe("http://127.0.0.1:4555/v1/live/sessions");
    expect(liveAttachUrl("sess_1", env)).toBe("ws://127.0.0.1:4555/v1/live/sessions/sess_1/attach");
  });
  it("ignores an override that is not loopback", () => {
    expect(liveBaseUrl({ TAKO_OPENAI_LIVE_URL: "http://evil.example:80" })).toBe("https://api.openai.com");
  });
  it("escapes the session id", () => {
    expect(liveAttachUrl("a/b", {})).toBe("wss://api.openai.com/v1/live/sessions/a%2Fb/attach");
  });
});

describe("liveErrorMessage", () => {
  it("blames the voice only when OpenAI names the voice", () => {
    expect(liveErrorMessage(400, "session.audio.output.voice")).toMatch(/voice/);
    expect(liveErrorMessage(400, "session.client")).not.toMatch(/voice/);
    expect(liveErrorMessage(400)).toMatch(/call settings/);
  });
});
