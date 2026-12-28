import { Check, KeyRound, X } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { noteAppCopySwitch, useAppCopySwitch } from "@/state/engine-install";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { RefreshEngines } from "./EngineLibrary";
import { SetupFrame, SetupHead } from "./EngineSetupFrame";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { keyForInstance } from "@/components/organisms/keys/key-catalog";
import { openKeySettings } from "@/components/organisms/keys/key-focus";

export function AppCopyNotice({ instance, className }: { instance: InstanceInfo; className?: string }) {
  if (!useAppCopySwitch(instance.instanceId)) return null;
  return (
    <div data-app-copy-notice className={cn("flex items-start gap-2", className)}>
      <p role="status" className="min-w-0 flex-1 text-[12px] leading-relaxed text-ink-secondary">
        {t("engineSetup.usingAppCopy", { name: instance.displayName })}
      </p>
      <IconButton square size="tight"
        label={t("engineSetup.usingAppCopyDismiss")}
        onClick={() => noteAppCopySwitch(instance.instanceId, false)}
      >
        <X size={12} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

export function AppCopySetup({ instance, className, rows }: { instance: InstanceInfo; className?: string; rows: boolean }) {
  const { dispatch } = useStore();
  return (
    <SetupFrame data-engine-setup-app-copy="" rows={rows} className={className}>
      <SetupHead rows={rows} icon={Check} title={t("engineSetup.appCopy.title", { name: instance.displayName })}
        description={t("engineSetup.appCopy.description", { name: instance.displayName })} />
      <AppCopyNotice instance={instance} className="mt-2" />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size={rows ? "row" : "window"} icon={<KeyRound aria-hidden="true" />}
          onClick={() => dispatch(openKeySettings(keyForInstance(instance.instanceId)))}
        >
          {t("engineSetup.apiKey.open")}
        </Button>
        <RefreshEngines key={instance.instanceId} />
      </div>
    </SetupFrame>
  );
}
