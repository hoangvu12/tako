import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const SEND_HOLD_MAX_MS = 15_000;
const SEND_TURN_WAIT_MS = 1_500;

export function useSendHold(busy: boolean, untilTurn: boolean, scope: string) {
  const [sendHeld, setSendHeld] = useState<string | null>(null);
  const [heldForTurn, setHeldForTurn] = useState<string | null>(null);
  const live = useRef({ busy, untilTurn });
  useLayoutEffect(() => { live.current = { busy, untilTurn }; });
  useEffect(() => {
    if (!sendHeld) return;
    const timer = setTimeout(() => setSendHeld((held) => (held === sendHeld ? null : held)), SEND_HOLD_MAX_MS);
    return () => clearTimeout(timer);
  }, [sendHeld]);
  useEffect(() => { setSendHeld(null); setHeldForTurn(null); }, [scope]);
  useEffect(() => {
    if (!heldForTurn) return;
    const release = () => { setHeldForTurn(null); setSendHeld((held) => (held === heldForTurn ? null : held)); };
    if (busy) { release(); return; }
    const timer = setTimeout(release, SEND_TURN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [busy, heldForTurn]);
  const holdSend = useCallback((sendId: string) => {
    setSendHeld(sendId);
    return () => {
      if (live.current.untilTurn && !live.current.busy) { setHeldForTurn(sendId); return; }
      setSendHeld((held) => (held === sendId ? null : held));
    };
  }, []);
  return { sendHeld, holdSend };
}
