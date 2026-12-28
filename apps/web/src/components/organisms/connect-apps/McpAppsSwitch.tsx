import { useState } from "react";
import { t } from "@/lib/i18n";
import { useToolServerSaves } from "@/state/server-data/tool-servers";
import { Spinner } from "@/components/atoms/Spinner";
import { Switch } from "@/components/atoms/Switch";
import { friendlyError } from "@/lib/plain-error";

export function McpAppsSwitch({ server, disabled }: {
  server: { name: string; apps?: boolean; hasApps?: boolean };
  disabled: boolean;
}) {
  const { showApps } = useToolServerSaves();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (typeof server.apps !== "boolean") return null;
  if (server.apps && server.hasApps !== true) return null;
  const on = server.apps;
  const toggle = async () => {
    setBusy(true);
    setError(null);
    await showApps(server.name, !on)
      .catch((cause: unknown) => setError(friendlyError(cause)))
      .finally(() => setBusy(false));
  };
  return (
    <div data-mcp-apps={server.name} className="mt-3 flex items-center gap-3 border-t border-transparent pt-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-ink">{t("mcp.apps.title")}</div>
        <div role={error ? "alert" : undefined} className={error ? "mt-0.5 text-[12px] text-danger" : "mt-0.5 text-[12px] text-ink-secondary"}>{error ?? t("mcp.apps.desc")}</div>
      </div>
      {busy && <span className="flex text-ink-secondary"><Spinner /></span>}
      <Switch checked={on} disabled={disabled} onCheckedChange={toggle} aria-label={t("mcp.apps.toggleAria", { name: server.name })} />
    </div>
  );
}
