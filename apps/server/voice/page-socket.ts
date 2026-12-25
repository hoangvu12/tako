import type { IncomingMessage, ServerResponse } from "node:http";
import { WebSocketServer, type RawData, type WebSocket } from "ws";

import { isMobileOrigin, mobileBearer } from "../mobile/request.ts";
import { isSameOrigin, type RequestAuth } from "../request-auth.ts";
import type { Upgrades } from "../routes/upgrades.ts";

const LARGEST_FRAME_BYTES = 24_000 * Int16Array.BYTES_PER_ELEMENT;
const PING_MS = 15_000;

export const bytesOf = (data: RawData): Buffer => Array.isArray(data) ? Buffer.concat(data) : data instanceof ArrayBuffer ? Buffer.from(data) : data;

/** Security: only the app's own page, or the phone app's page with its session, may carry a person's sound. */
export const mayCarrySound = (req: IncomingMessage, auth: RequestAuth): boolean =>
  auth.scopes.includes("admin") && Boolean(isMobileOrigin(req.headers.origin) ? mobileBearer(req, auth) : isSameOrigin(req));

/** The sockets of one address. `waiting` is what opens a request's socket, or null when it asked for none. */
export function createPageSockets(upgrades: Upgrades, owns: (path: string) => boolean): { waiting(req: IncomingMessage, res: ServerResponse): ((joined: (ws: WebSocket) => void) => void) | null } {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LARGEST_FRAME_BYTES });
  upgrades.route(owns);
  return {
    waiting: (req, res) => {
      const pending = upgrades.pending(req);
      return pending ? (joined) => {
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
          ws.on("pong", () => { alive = true; });
          ws.on("error", () => ws.terminate());
          ws.on("close", () => clearInterval(ping));
          joined(ws);
        });
      } : null;
    },
  };
}
