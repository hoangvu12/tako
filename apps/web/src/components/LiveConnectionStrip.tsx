import { useEffect, useState } from "react";
import { CloudOff, Loader2 } from "../icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { ELEVATED_FLOAT } from "./elevated";

export const RECONNECTING_AFTER_MS = 4_000;

export function LiveConnectionStrip({ connected, hydrated }: { connected: boolean; hydrated: boolean }) {
  const [late, setLate] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    setLate(false);
    if (connected) return;
    const timer = setTimeout(() => setLate(true), RECONNECTING_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  if (!hydrated) return null;
  // navigator.onLine is wrong behind some VPNs and network setups: a live stream proves the connection
  const notice = connected ? null : !online ? "offline" : late ? "reconnecting" : null;
  if (!notice) return null;
  return <div role="status" data-live-connection={notice} className={cn("flex w-fit max-w-full items-center gap-2 rounded-[18px] px-3.5 py-2 text-[13px] leading-[18px] text-ink-secondary", ELEVATED_FLOAT)}>
    {notice === "offline" ? <CloudOff size={14} className="shrink-0" aria-hidden="true" /> : <Loader2 size={14} className="shrink-0 animate-spin" aria-hidden="true" />}
    <span>{t(notice === "offline" ? "liveConnection.offline" : "liveConnection.reconnecting")}</span>
  </div>;
}
