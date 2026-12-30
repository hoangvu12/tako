import { useState } from "react";

import { friendlyError } from "@/lib/plain-error";

export function useAct() {
  const [isBusy, setBusy] = useState(false), [trouble, setTrouble] = useState<string | null>(null);
  const act = async (does: () => Promise<unknown>, then?: () => void) => {
    setTrouble(null);
    setBusy(true);
    try {
      await does();
      then?.();
    } catch (cause) {
      setTrouble(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  return { isBusy, trouble, setTrouble, act };
}
