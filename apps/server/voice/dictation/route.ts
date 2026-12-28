import { WebSocket } from "ws";

import type { DictationFrame, DictationPageFrame } from "../../../../packages/shared/voice-dictation.ts";
import { PASS, type RouteHandler } from "../../routes/table.ts";
import type { Upgrades } from "../../routes/upgrades.ts";
import { bytesOf, createPageSockets, mayCarrySound } from "../page-socket.ts";
import { jsonIn } from "../service-socket.ts";
import type { DictationEvent, DictationLine, DictationService, OpenDictation } from "./contract.ts";
import { failureIn, joined } from "./live-line.ts";

const DICTATION = "/api/voice/dictation";
const LONGEST_TAKE_MS = 5 * 60_000;
const LAST_WORDS_MS = 8_000;

export interface DictationRouteDeps {
  upgrades: Upgrades;
  now(): ({ service: DictationService } & OpenDictation) | { trouble: Extract<DictationEvent, { type: "failed" }>["why"] } | null;
}

function startTake(ws: WebSocket, { service, ...input }: { service: DictationService } & OpenDictation): void {
  const stop = new AbortController(), early: Uint8Array[] = [];
  let line: DictationLine | null = null, finishing = false, over = false, words = "";
  let lastWords: ReturnType<typeof setTimeout> | undefined;
  const longest = setTimeout(() => finish(), LONGEST_TAKE_MS);

  const tell = (frame: DictationFrame) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame)); };
  const end = (last?: Extract<DictationEvent, { type: "done" | "failed" }>) => {
    if (over) return;
    over = true;
    clearTimeout(longest);
    clearTimeout(lastWords);
    stop.abort();
    line?.cancel();
    if (!last) return;
    tell(last);
    ws.close(1000);
  };
  const giveUpUnlessMoreComes = () => {
    clearTimeout(lastWords);
    lastWords = setTimeout(() => end(line ? { type: "done", text: words } : { type: "failed", why: "network" }), LAST_WORDS_MS);
  };
  const finish = () => {
    if (finishing || over) return;
    finishing = true;
    giveUpUnlessMoreComes();
    line?.finish();
  };

  ws.on("message", (data, binary) => {
    if (over) return;
    if (!binary) {
      if (jsonIn<DictationPageFrame>(data)?.type === "finish") finish();
    } else if (!finishing) {
      if (line) line.sound(bytesOf(data));
      else early.push(bytesOf(data));
    }
  });
  ws.on("close", () => end());

  service.open(input, (event) => {
    if (over || event.type === "sentence-ended") return;
    if (event.type !== "words") return end(event);
    words = joined([event.settled, event.loose]);
    tell(event);
    if (finishing) giveUpUnlessMoreComes();
  }, stop.signal).then((opened) => {
    if (over) return opened.cancel();
    line = opened;
    tell({ type: "open" });
    for (const pcm of early) line.sound(pcm);
    if (finishing) line.finish();
  }, (error) => end(failureIn(error)));
}

export function createDictationRoute({ upgrades, now }: DictationRouteDeps): RouteHandler {
  const sockets = createPageSockets(upgrades, (path) => path === DICTATION);
  return async ({ req, res, path, method, auth, json }) => {
    if (method !== "GET" || path !== DICTATION) return PASS;
    if (!mayCarrySound(req, auth)) return json(res, 403, { error: "forbidden" });
    const picked = now();
    if (!picked) return json(res, 409, { error: "No dictation service is set up." });
    const accept = sockets.acceptorFor(req, res);
    if (!accept) return json(res, 426, { error: "WebSocket upgrade required" });
    accept((ws) => {
      if ("service" in picked) return startTake(ws, picked);
      ws.send(JSON.stringify({ type: "failed", why: picked.trouble } satisfies DictationFrame));
      ws.close(1000);
    });
  };
}
