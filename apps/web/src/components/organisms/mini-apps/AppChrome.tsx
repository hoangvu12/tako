import { useEffect, useState, type ReactNode } from "react";
import { AppWindow, CircleAlert, Forward, Info, RotateCw } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { AppNetwork } from "../../../../../../packages/shared/app";
import { Spinner } from "@/components/atoms/Spinner";
import { TextButton } from "@/components/atoms/TextButton";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";

export const APP_SURFACE = "w-full overflow-hidden rounded-2xl bg-composer ring-1 ring-transparent";

export function formatAppBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AppHeader({
  title,
  origin,
  infoId,
  infoOpen,
  onInfo,
  onReload,
  onForward,
  reloading = false,
  bordered,
}: {
  title: string;
  origin: string;
  infoId: string;
  infoOpen: boolean;
  onInfo(): void;
  onReload?: () => void;
  onForward?: () => void;
  reloading?: boolean;
  bordered: boolean;
}) {
  return (
    <div data-app-header className={cn("flex items-start gap-3", bordered ? "px-4 pb-3 pt-3.5" : "pb-2")}>
      <div className="min-w-0 flex-1">
        <div title={title} className="truncate text-lead font-semibold leading-6 text-ink"><bdi dir="auto">{title}</bdi></div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-label leading-snug text-ink-secondary">
          <AppWindow aria-hidden="true" size={13} className="shrink-0 text-ink-tertiary" />
          <span dir="auto" className="min-w-0 truncate">{origin}</span>
        </div>
      </div>
      <div className="-me-1.5 mt-0.5 flex shrink-0 items-center gap-0.5">
        <IconButton
          size="row"
          label={t("app.info")}
          aria-expanded={infoOpen}
          aria-controls={infoId}
          onClick={onInfo}
        >
          <Info size={15} />
        </IconButton>
        {onReload && (
          <IconButton size="row" label={t("app.reload")} onClick={onReload} busy={reloading}><RotateCw size={14} /></IconButton>
        )}
        {onForward && <IconButton size="row" label={t("chat.forward")} onClick={onForward}><Forward size={15} className="rtl:-scale-x-100" /></IconButton>}
      </div>
    </div>
  );
}

function OriginList({ origins }: { origins: readonly string[] }) {
  if (!origins.length) return <span className="text-ink-tertiary">{t("app.info.nothing")}</span>;
  return <span className="[overflow-wrap:anywhere]">{origins.join(", ")}</span>;
}

export function AppInfo({ id, network, bytes, bordered }: { id: string; network: AppNetwork; bytes: number; bordered: boolean }) {
  const rows: Array<[string, ReactNode]> = [
    [t("app.info.loads"), <OriginList key="r" origins={network.resources} />],
    [t("app.info.connects"), <OriginList key="c" origins={network.connect} />],
  ];
  if (network.refused?.length) rows.push([t("app.info.refused"), <span key="x" className="[overflow-wrap:anywhere]">{network.refused.join(", ")}</span>]);
  if (bytes > 0) rows.push([t("app.info.size"), formatAppBytes(bytes)]);
  rows.push([t("app.info.off"), t("app.info.offList")]);
  return (
    <div id={id} data-app-info className={cn("border-t border-transparent py-2.5 text-label", bordered ? "mx-4" : "mb-2")}>
      <p className="mb-2 text-ink-secondary">{t("app.info.sandbox")}</p>
      <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="whitespace-nowrap text-ink-tertiary">{label}</dt>
            <dd className="min-w-0 text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function AppStrip({ text, action, bordered }: {
  text: string;
  action?: { label: string; onClick(): void };
  bordered: boolean;
}) {
  return (
    <div role="status" data-app-strip className={cn("flex items-center gap-2 border-t border-transparent py-2.5 text-label text-ink-secondary", bordered ? "mx-4" : "mt-2")}>
      <CircleAlert aria-hidden="true" size={14} className="shrink-0 text-warning" />
      <span dir="auto" className="min-w-0 flex-1 break-words">{text}</span>
      {action && <TextButton look="accent" onClick={action.onClick}>{action.label}</TextButton>}
    </div>
  );
}

export function AppPlaceholder({ height, loading, open, label }: {
  height: number;
  loading?: boolean;
  open?: () => void;
  label?: string;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(timer);
  }, [loading]);
  return (
    <div data-app-placeholder className="flex w-full flex-col items-center justify-center gap-2 px-4 text-center" style={{ height }}>
      {loading && slow && (
        <span role="status" className="flex items-center gap-1.5 text-label text-ink-tertiary">
          <Spinner />
          {t("app.loading")}
        </span>
      )}
      {!loading && open && <AppOpenButton label={label ?? t("app.open")} onClick={open} />}
    </div>
  );
}

export function AppOpenButton({ label, onClick }: { label: string; onClick(): void }) {
  return <Button size="row" icon={<AppWindow />} onClick={onClick}>{label}</Button>;
}
