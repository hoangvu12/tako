import { useState } from "react";
import { t } from "@/lib/i18n";
import { useToolServerSaves } from "@/state/server-data/tool-servers";
import { Spinner } from "@/components/atoms/Spinner";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { HintOrError } from "@/components/molecules/Row";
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
    <SwitchRow data-mcp-apps={server.name} title={t("mcp.apps.title")} hint={error ? <HintOrError hint={t("mcp.apps.desc")} error={error} /> : t("mcp.apps.desc")}
      extra={busy && <span className="flex text-ink-secondary"><Spinner /></span>} checked={on} disabled={disabled} onChange={toggle} label={t("mcp.apps.toggleAria", { name: server.name })} />
  );
}
