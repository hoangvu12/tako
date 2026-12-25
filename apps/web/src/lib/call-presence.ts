import { useEffect } from "react";
import { useOnCall } from "./call";

export function useReportCallPresence(): void {
  const active = useOnCall() !== null;
  useEffect(() => {
    void window.takoDesktop?.callActive?.(active);
  }, [active]);
}
