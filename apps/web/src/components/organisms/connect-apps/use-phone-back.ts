import { useCallback, useEffect, useRef } from "react";
import { phoneApp } from "@/lib/store-app";
import { closesOnBack } from "@/mobile/back-layers";

export function useConnectAppsPhoneBack(hasTrail: boolean, back: () => void, onClose: () => void) {
  const phone = phoneApp();
  const backRef = useRef(() => {});
  backRef.current = () => { if (hasTrail) back(); else onClose(); };
  const handleBack = useCallback(() => backRef.current(), []);
  useEffect(() => (phone && hasTrail ? closesOnBack(handleBack) : undefined), [phone, hasTrail, handleBack]);
  return { phone, handleBack };
}
