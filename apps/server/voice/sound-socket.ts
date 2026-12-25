import { WebSocketServer, type RawData } from "ws";
import { z } from "zod";

import type { CallFrame } from "../../../packages/shared/voice-call.ts";
import { isMobileOrigin, mobileBearer } from "../mobile/request.ts";
import { isSameOrigin, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Upgrades } from "../routes/upgrades.ts";

const SOUND = /^\/api\/voice\/call\/([\w-]{1,120})\/sound$/;
/** A second of 24 kHz sound; the page sends tens of milliseconds at a time. */
const LARGEST_FRAME_BYTES = 48_000;
const PING_MS = 15_000;
/** What a browser sends when its page is closed or reloaded. */
const GOING_AWAY = 1001;

export interface SoundPage {
  sound(pcm: Uint8Array): void;
  tell(frame: CallFrame): void;
  close(): void;
}

export interface SoundCall {
  sound(pcm: Uint8Array): void;
  heard(turn: string, ms: number): void;
  /** `left`: the page was closed, so it does not come back. */
  gone(left: boolean): void;
}

export interface SoundSocketDeps {
  upgrades: Upgrades;
  /** Null when this caller holds no such call. */
  call(callId: string, auth: RequestAuth): ((page: SoundPage) => SoundCall) | null;
}

const pageFrame = z.object({ type: z.literal("heard"), turn: z.string().max(200), ms: z.number().min(0) });

const bytesOf = (data: RawData): Buffer => Array.isArray(data) ? Buffer.concat(data) : data instanceof ArrayBuffer ? Buffer.from(data) : data;

function frameIn(data: RawData): z.output<typeof pageFrame> | null {
  try { return pageFrame.parse(JSON.parse(bytesOf(data).toString("utf8"))); }
  catch { return null; }
}

export function createSoundSocket({ upgrades, call }: SoundSocketDeps): RouteHandler {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LARGEST_FRAME_BYTES });
  upgrades.route((path) => SOUND.test(path));
  return async ({ req, res, path, method, auth, json }) => {
    const callId = SOUND.exec(path)?.[1];
    if (method !== "GET" || !callId) return PASS;
    if (!auth.scopes.includes("admin") || (isMobileOrigin(req.headers.origin) ? !mobileBearer(req, auth) : !isSameOrigin(req))) return json(res, 403, { error: "forbidden" });
    const pending = upgrades.pending(req);
    if (!pending) return json(res, 426, { error: "WebSocket upgrade required" });
    const join = call(callId, auth);
    if (!join) return json(res, 404, { error: "That call is not running." });
    res.detachSocket(pending.socket);
    pending.release();
    sockets.handleUpgrade(req, pending.socket, pending.head, (ws) => {
      let alive = true;
      const ping = setInterval(() => {
        if (!alive) return ws.terminate();
        alive = false;
        ws.ping();
      }, PING_MS);
      ping.unref();
      const joined = join({
        sound: (pcm) => ws.send(pcm, { binary: true }),
        tell: (frame) => ws.send(JSON.stringify(frame)),
        close: () => ws.close(1000),
      });
      ws.on("pong", () => { alive = true; });
      ws.on("message", (data, binary) => {
        if (binary) return joined.sound(bytesOf(data));
        const frame = frameIn(data);
        if (frame) joined.heard(frame.turn, frame.ms);
      });
      ws.on("error", () => ws.terminate());
      ws.on("close", (code) => {
        clearInterval(ping);
        joined.gone(code === GOING_AWAY);
      });
    });
  };
}
