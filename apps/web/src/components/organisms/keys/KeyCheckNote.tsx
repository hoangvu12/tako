import { Check, CircleAlert, ExternalLink, TriangleAlert } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { KeyCheckView } from "./key-check-view";
import { TextButton } from "@/components/atoms/TextButton";

const LINK = "inline-flex items-center gap-1 px-1.5 py-px text-small text-ink-secondary not-forced-colors:outline-none hover:text-ink hover:underline";

export function KeyCheckNote({ view, keyHref, creditHref, onSaveAnyway, onUseModel, saveAnywayLabel, busy = false }: {
  view: KeyCheckView;
  keyHref?: string;
  creditHref?: string;
  onSaveAnyway?: () => void;
  onUseModel?: (model: string) => void;
  saveAnywayLabel?: string;
  busy?: boolean;
}) {
  const Icon = view.tone === "ok" ? Check : view.tone === "warn" ? TriangleAlert : CircleAlert;
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{label}<ExternalLink size={11} aria-hidden="true" /></a>
  );
  const actions = [
    view.outcome === "wrong_key" && keyHref && link(keyHref, t("keys.check.getKey")),
    view.outcome === "no_credit" && (creditHref ?? keyHref) && link((creditHref ?? keyHref)!, t("keys.check.addCredit")),
    view.outcome === "wrong_model" && view.suggestedModel && onUseModel && (
      <TextButton size="small" key="model" data-key-check-use-model disabled={busy} onClick={() => onUseModel(view.suggestedModel!)}>
        {t("keys.check.useModel", { model: view.suggestedModel })}
      </TextButton>
    ),
    view.confirm && onSaveAnyway && (
      <TextButton size="small" key="anyway" data-key-check-anyway disabled={busy} onClick={onSaveAnyway}>
        {saveAnywayLabel ?? t("keys.check.saveAnyway")}
      </TextButton>
    ),
  ].filter(Boolean);
  return (
    <div data-key-check={view.outcome} role={view.tone === "ok" ? "status" : "alert"} className="m-0 flex gap-1.5 text-small">
      <Icon size={13} aria-hidden="true" className={cn("mt-px shrink-0", view.tone === "ok" ? "text-success" : view.tone === "warn" ? "text-warning" : "text-danger")} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className={cn(view.tone === "ok" ? "text-ink" : view.tone === "warn" ? "text-warning" : "text-danger")}>{view.title}</span>
        <span className="text-pretty text-ink-secondary">{view.line}</span>
        {actions.length > 0 && <span className="-ms-1.5 mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-1">{actions.map((action, index) => <span key={index}>{action}</span>)}</span>}
      </div>
    </div>
  );
}
