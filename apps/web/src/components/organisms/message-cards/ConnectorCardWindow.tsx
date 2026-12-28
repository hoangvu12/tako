import { appPlace, pathInWords } from "../../../../../../packages/shared/app-places";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { ServiceTile, type TileArt } from "@/components/atoms/icons/ServiceIcon";
import { GrokDialog, mdPrimaryCls } from "@/components/molecules/GrokDialog";
import { TakoPicture } from "@/components/molecules/TakoPicture";
import { cn } from "@/lib/cn";

const ART_SIZE = 52;
const CENTRED_BESIDE_CLOSE = "ps-7";
const PROMISES: Array<[IconName, "connectors.window.password" | "connectors.window.approve" | "connectors.window.remove"]> = [
  ["lock", "connectors.window.password"],
  ["sliders", "connectors.window.approve"],
  ["shield", "connectors.window.remove"],
];

export function ConnectorCardWindow({ app, onContinue, onClose }: { app: TileArt; onContinue: () => void; onClose: () => void }) {
  const name = app.label;
  const apps = appPlace("connect-apps");
  const whereToManage = phoneApp() && apps.phonePath
    ? t("connectors.window.managePhone", { place: pathInWords(apps, apps.phonePath, t, "") })
    : t("connectors.window.manage", { place: pathInWords(apps, apps.path, t, "") });
  return (
    <GrokDialog
      width={400}
      onClose={onClose}
      data-panel-modal="connect-app"
      title={<span className={cn("block text-center", CENTRED_BESIDE_CLOSE)}>{t("connectors.window.title", { name })}</span>}
      art={(
        <div aria-hidden="true" className={cn("flex w-full items-center justify-center gap-4 pt-3", CENTRED_BESIDE_CLOSE)}>
          <TakoPicture look="plain" size={ART_SIZE} />
          <span className="flex gap-1">{[0, 1, 2].map((dot) => <span key={dot} className="size-[3px] rounded-full bg-ink/40" />)}</span>
          <ServiceTile size={ART_SIZE} card={app} />
        </div>
      )}
    >
      <p className="m-0 px-2.5 text-center text-[14px] leading-5 tracking-[0.01em] text-ink/[0.68] text-pretty">{t("connectors.window.about")}</p>
      <ul className="m-0 mt-5 flex list-none flex-col gap-3 rounded-[14px] p-3.5 ring-[0.5px] ring-ink/15">
        {PROMISES.map(([icon, key]) => (
          <li key={key} className="flex items-center gap-3 text-[14px] leading-5 tracking-[0.01em] text-ink">
            <Icon name={icon} size={16} className="shrink-0 text-ink/[0.68]" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{t(key, { name })}</span>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-4 text-center text-[12px] leading-4 tracking-[0.01em] text-ink/[0.56] text-pretty">{whereToManage}</p>
      <button type="button" data-autofocus onClick={onContinue} className={cn(mdPrimaryCls, "mb-2 mt-4 w-full text-[14px] font-medium leading-5")}>{t("connectors.action.continue")}</button>
    </GrokDialog>
  );
}
