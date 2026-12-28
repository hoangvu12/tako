import { useCallback, useEffect, useRef, useState } from "react";
import { productName } from "@/lib/brand";
import type { ComputerControlAction } from "@/lib/computer-control";
import { lastScreen, newTrailId, trail, trailError, trailHeaders } from "@/lib/trail";
import { api } from "@/state/store";
import { COMPUTER_CONTROL_HEARTBEAT_MS } from "../../../../../../packages/shared/wire";

export interface TakeoverSnapshot {
  held: boolean;
  /** This view's lease holds the computer; absent from a plain take or release. */
  owned?: boolean;
}

/** Another device's hand-back and this view's next take can arrive out of order; only a release that lasts ends a session. */
const RELEASE_SETTLE_MS = 1_500;

/** `crypto.randomUUID` exists only in secure contexts, and a phone may reach the app over plain LAN http. */
const newLeaseId = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** `cid` names this take-over in the trail on both ends (sent as x-tako-trail) */
type Request = (action: "take" | "release", controlLeaseId?: string, cid?: string) => Promise<TakeoverSnapshot>;

function post(path: string, body: unknown, cid?: string): void {
  void fetch(path, { method: "POST", headers: { "content-type": "application/json", ...(cid ? { "x-tako-trail": cid } : {}) }, body: JSON.stringify(body), keepalive: true })
    .catch(() => {});
}

export const readComputerControl = (botId: string): Promise<unknown> => api(`/api/bots/${botId}/computer/control`);

export const askForComputerControl = (botId: string, action: ComputerControlAction, controlLeaseId?: string, cid?: string): Promise<unknown> =>
  api(`/api/bots/${botId}/computer/control`, {
    method: "POST",
    headers: { "content-type": "application/json", ...trailHeaders(cid) },
    body: JSON.stringify({ action, ...(controlLeaseId ? { controlLeaseId } : {}) }),
  });

/**
 * Taking control where the person watches: the panel's own picture becomes the live, drivable desktop at once, and the
 * bot's computer calls wait. Leaving it in any way (Hand back, closing the panel or the page, another conversation)
 * gives the computer back, but only a hold this view took: another device's stays.
 */
export function useComputerTakeover({ botId, session, held, request }: {
  botId: string;
  /** The bot, conversation and computer being watched; a new one ends a session started on the old. */
  session: string;
  held: boolean;
  request: Request;
}) {
  const [here, setHere] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [handingBack, setHandingBack] = useState(false);
  const lease = useRef<{ id: string; cid?: string; at?: number } | null>(null);
  const target = useRef(session);
  target.current = session;
  const generation = useRef(0);

  const end = useCallback(() => {
    setHere(false);
    setExpanded(false);
  }, []);

  const leave = useCallback(() => {
    generation.current += 1;
    const mine = lease.current;
    lease.current = null;
    end();
    if (!mine) return;
    trail("takeover.end", { bot: botId, cid: mine.cid, how: "left", heldMs: mine.at ? Math.round(performance.now() - mine.at) : undefined });
    post(`/api/bots/${botId}/computer/control`, { action: "release", controlLeaseId: mine.id }, mine.cid);
  }, [botId, end]);

  const take = useCallback(async (expand = false) => {
    const id = newLeaseId();
    const attempt = ++generation.current;
    const cid = newTrailId(), startedAt = performance.now();
    let snap: TakeoverSnapshot;
    try { snap = await request("take", id, cid); }
    catch (error) { trailError("takeover.failed", error, { bot: botId, cid, screen: lastScreen() }); throw error; }
    if (generation.current !== attempt || target.current !== session) {
      trail("takeover.start", { bot: botId, cid, ok: false, reason: "superseded", ms: Math.round(performance.now() - startedAt) });
      if (snap.owned) post(`/api/bots/${botId}/computer/control`, { action: "release", controlLeaseId: id }, cid);
      return;
    }
    trail("takeover.start", { bot: botId, cid, ok: snap.held, owned: snap.owned === true, ms: Math.round(performance.now() - startedAt), screen: lastScreen() });
    if (!snap.held) throw new Error(`${productName()} could not confirm computer control`);
    lease.current = snap.owned ? { id, cid, at: performance.now() } : null;
    setHere(true);
    setExpanded(expand);
  }, [request, botId, session]);

  const handBack = useCallback(async (keepExpanded = false) => {
    generation.current += 1;
    const mine = lease.current;
    lease.current = null;
    if (keepExpanded) setHere(false); else end();
    setHandingBack(true);
    trail("takeover.end", { bot: botId, cid: mine?.cid, how: "hand-back", heldMs: mine?.at ? Math.round(performance.now() - mine.at) : undefined });
    try {
      await request("release", undefined, mine?.cid);
    } finally {
      setHandingBack(false);
    }
  }, [end, request, botId]);

  useEffect(() => leave, [session, leave]);
  useEffect(() => {
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [leave]);
  useEffect(() => {
    if (!here) return;
    const timer = setInterval(() => {
      const mine = lease.current;
      if (mine) post(`/api/bots/${botId}/computer/control`, { action: "check", controlLeaseId: mine.id }, mine.cid);
    }, COMPUTER_CONTROL_HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [here, botId]);
  useEffect(() => {
    if (!here || held) return;
    const timer = setTimeout(() => {
      const mine = lease.current;
      lease.current = null;
      if (mine) trail("takeover.end", { bot: botId, cid: mine.cid, how: "released-elsewhere", heldMs: mine.at ? Math.round(performance.now() - mine.at) : undefined });
      end();
    }, RELEASE_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [here, held, end, botId]);

  return { here, expanded, setExpanded, handingBack, take, handBack, leave };
}
