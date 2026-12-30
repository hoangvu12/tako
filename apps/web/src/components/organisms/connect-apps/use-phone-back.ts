import { useCallback, useEffect, useRef } from "react";
import { phoneApp } from "@/lib/store-app";
import { wakeSystemControls } from "@/lib/system-control";
import { closesOnBack } from "@/mobile/back-layers";

export function useConnectAppsPhoneBack(hasTrail: boolean, back: () => void, onClose: () => void) {
  const phone = phoneApp();
  const backRef = useRef(() => {});
  backRef.current = () => { if (hasTrail) back(); else onClose(); };
  const handleBack = useCallback(() => backRef.current(), []);
  useEffect(() => {
    if (!phone) return;
    wakeSystemControls();
    const stopBack = hasTrail ? closesOnBack(handleBack) : null;
    return () => { stopBack?.(); wakeSystemControls(); };
  }, [phone, hasTrail, handleBack]);
  return { phone, handleBack };
}
