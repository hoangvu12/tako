import { useCallback, useEffect, useRef } from "react";
import { phoneApp } from "@/lib/store-app";
import { closesOnBack } from "@/mobile/Sheet";

export function useConnectAppsPhoneBack(trailDepth: number, back: () => void, onClose: () => void) {
  const phone = phoneApp();
  const hasTrail = trailDepth > 0;
  const backRef = useRef(() => {});
  backRef.current = () => { if (hasTrail) back(); else onClose(); };
  const handleBack = useCallback(() => backRef.current(), []);
  useEffect(() => (phone && hasTrail ? closesOnBack(handleBack) : undefined), [phone, hasTrail, handleBack]);
  return { phone, handleBack };
}
