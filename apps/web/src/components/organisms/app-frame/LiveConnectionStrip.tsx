import { useEffect, useState } from "react";
import { Spinner } from "@/components/atoms/Spinner";
import { CloudOff } from "@/icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { onServerMachine } from "@/lib/server-machine";
import { ELEVATED_FLOAT } from "@/components/atoms/elevated";

export const RECONNECTING_AFTER_MS = 4_000;

export function LiveConnectionStrip({ connected, hydrated }: { connected: boolean; hydrated: boolean }) {
  const [late, setLate] = useState(false);
  const [browserSaysOnline, setBrowserSaysOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const on = () => setBrowserSaysOnline(true), off = () => setBrowserSaysOnline(false);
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
  const notice = connected ? null : !browserSaysOnline && (late || !onServerMachine()) ? "offline" : late ? "reconnecting" : null;
  if (!notice) return null;
  return <div role="status" data-live-connection={notice} className={cn("flex w-fit max-w-full items-center gap-2 rounded-card px-3.5 py-2 text-label text-ink-secondary", ELEVATED_FLOAT)}>
    {notice === "offline" ? <CloudOff size={14} className="shrink-0" aria-hidden="true" /> : <Spinner />}
    <span>{t(notice === "offline" ? "liveConnection.offline" : "liveConnection.reconnecting")}</span>
  </div>;
}
