import type { RawData } from "ws";
import { z } from "zod";

import { CALL_ALIVE_MS, type CallFrame } from "../../../packages/shared/voice-call.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Upgrades } from "../routes/upgrades.ts";
import { bytesOf, createPageSockets, mayCarrySound } from "./page-socket.ts";

const CALL_SOUND_SOCKET = /^\/api\/voice\/call\/([\w-]{1,120})\/sound$/;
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
  pause(): void;
  gone(left: boolean): void;
}

export interface SoundSocketDeps {
  upgrades: Upgrades;
  call(callId: string, auth: RequestAuth): ((page: SoundPage) => SoundCall) | null;
}

export const pageFrame = z.union([
  z.object({ type: z.literal("heard"), turn: z.string().max(200), ms: z.number().min(0) }),
  z.object({ type: z.literal("pause") }),
]);

function frameIn(data: RawData): z.output<typeof pageFrame> | null {
  try { return pageFrame.parse(JSON.parse(bytesOf(data).toString("utf8"))); }
  catch { return null; }
}

export function createSoundSocket({ upgrades, call }: SoundSocketDeps): RouteHandler {
  const sockets = createPageSockets(upgrades, (path) => CALL_SOUND_SOCKET.test(path));
  return async ({ req, res, path, method, auth, json }) => {
    const callId = CALL_SOUND_SOCKET.exec(path)?.[1];
    if (method !== "GET" || !callId) return PASS;
    if (!mayCarrySound(req, auth)) return json(res, 403, { error: "forbidden" });
    const accept = sockets.acceptorFor(req, res);
    if (!accept) return json(res, 426, { error: "WebSocket upgrade required" });
    const join = call(callId, auth);
    if (!join) return json(res, 404, { error: "That call is not running." });
    accept((ws) => {
      const joined = join({
        sound: (pcm) => ws.send(pcm, { binary: true }),
        tell: (frame) => ws.send(JSON.stringify(frame)),
        close: () => ws.close(1000),
      });
      ws.on("message", (data, binary) => {
        if (binary) return joined.sound(bytesOf(data));
        const frame = frameIn(data);
        if (frame?.type === "heard") joined.heard(frame.turn, frame.ms);
        else if (frame) joined.pause();
      });
      const sayAlive = () => ws.send(JSON.stringify({ type: "alive" } satisfies CallFrame));
      sayAlive();
      const alive = setInterval(sayAlive, CALL_ALIVE_MS);
      alive.unref();
      ws.on("close", (code) => {
        clearInterval(alive);
        joined.gone(code === GOING_AWAY);
      });
    });
  };
}
