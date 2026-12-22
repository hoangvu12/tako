import { useEffect, useState } from "react";
import type { MacControlStatus } from "../../../../packages/shared/mac-control";
import { t } from "@/lib/i18n";
import { useDeviceApi } from "@/lib/other-device";
import { ApiError } from "@/state/api";
import { NoteRow, SwitchRow } from "./ListRows";

const POLL_MS = 10_000;

export function useMacControl(): [MacControlStatus | "notLoaded" | null, (next: MacControlStatus) => void] {
  const [status, setStatus] = useState<MacControlStatus | "notLoaded" | null>(null);
  const request = useDeviceApi();
  useEffect(() => {
    const abort = new AbortController();
    const tick = () => void request<MacControlStatus>("/api/mac", { signal: abort.signal, background: true }).then(setStatus, (error: unknown) => {
      if (!abort.signal.aborted) setStatus(error instanceof ApiError && error.status === 404 ? null : "notLoaded");
    });
    tick();
    const timer = window.setInterval(tick, POLL_MS);
    return () => { abort.abort(); window.clearInterval(timer); };
  }, [request]);
  return [status, setStatus];
}

export function MacControlRow() {
  const [status, setStatus] = useMacControl();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (status === "notLoaded") return <NoteRow tone="danger">{t("macControl.notLoaded")}</NoteRow>;
  if (!status?.available) return null;

  const toggle = async () => {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/mac", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !status.enabled }) });
      if (!response.ok) throw new Error();
      setStatus(await response.json() as MacControlStatus);
    } catch {
      setError(t("macControl.error"));
    } finally {
      setPending(false);
    }
  };

  const hint = !status.enabled ? t("macControl.hint") : status.online ? t("macControl.online", { name: status.name ?? "Mac" }) : t("macControl.offline");
  return (
    <>
      <SwitchRow
        data-settings-row="mac-control"
        title={t("macControl.title")}
        hint={<span aria-live="polite">{hint}</span>}
        checked={status.enabled}
        disabled={pending}
        onChange={() => void toggle()}
      />
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </>
  );
}
