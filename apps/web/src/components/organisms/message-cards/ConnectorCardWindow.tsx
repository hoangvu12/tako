import { useState, type ReactNode } from "react";

import { appPlace, pathInWords } from "../../../../../../packages/shared/app-places";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { ServiceTile, type TileArt } from "@/components/atoms/icons/ServiceIcon";
import { Dialog } from "@/components/molecules/Dialog";
import { TakoPicture } from "@/components/molecules/TakoPicture";
import { Button } from "@/components/atoms/Button";
import { Checkbox } from "@/components/atoms/Checkbox";
import { TileStack } from "@/components/molecules/TileStack";
import { listingIcon } from "@/components/organisms/connect-apps/native-entries";
import type { SignInTogether } from "@/components/organisms/connect-apps/sign-in-together";
import { cn } from "@/lib/cn";

const ART_SIZE = 52;
const CENTRED_BESIDE_CLOSE = "ps-7 drawer:ps-13";
const PROMISES: Array<[IconName, "connectors.window.password" | "connectors.window.approve" | "connectors.window.remove"]> = [
  ["lock", "connectors.window.password"],
  ["sliders", "connectors.window.approve"],
  ["shield", "connectors.window.remove"],
];

function ConnectWindow({ title, about, mark, action, onContinue, onClose, children }: {
  title: string;
  about: string;
  mark: ReactNode;
  action: string;
  onContinue: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const apps = appPlace("connect-apps");
  const whereToManage = phoneApp() && apps.phonePath
    ? t("connectors.window.managePhone", { place: pathInWords(apps, apps.phonePath, t, "") })
    : t("connectors.window.manage", { place: pathInWords(apps, apps.path, t, "") });
  return (
    <Dialog
      onClose={onClose}
      data-panel-modal="connect-app"
      title={<span className="block ps-4.5 text-center text-title drawer:ps-12">{title}</span>}
      art={(
        <div aria-hidden="true" className={cn("flex w-full items-center justify-center gap-4 pt-3 [--surface:var(--color-app)] drawer:[--surface:var(--window-page)]", CENTRED_BESIDE_CLOSE)}>
          <TakoPicture look="plain" size={ART_SIZE} />
          <span className="flex gap-1">{[0, 1, 2].map((dot) => <span key={dot} className="size-[3px] rounded-full bg-ink/40" />)}</span>
          {mark}
        </div>
      )}
      footer={<Button look="primary" data-autofocus onClick={onContinue} className="flex-1">{action}</Button>}
    >
      <p className="m-0 px-2.5 text-center text-[14px] leading-5 tracking-[0.01em] text-ink/[0.68] text-pretty">{about}</p>
      {children}
      <p className="m-0 mt-4 text-center text-[12px] leading-4 tracking-[0.01em] text-ink/[0.56] text-pretty">{whereToManage}</p>
    </Dialog>
  );
}

export function ConnectorCardWindow({ app, onContinue, onClose }: { app: TileArt; onContinue: () => void; onClose: () => void }) {
  const name = app.label;
  return (
    <ConnectWindow title={t("connectors.window.title", { name })} about={t("connectors.window.about")} mark={<ServiceTile size={ART_SIZE} card={app} />} action={t("connectors.action.continue")} onContinue={onContinue} onClose={onClose}>
      <ul className="m-0 mt-5 flex list-none flex-col gap-3 rounded-[14px] p-3.5 ring-[0.5px] ring-ink/15 drawer:rounded-[16px] drawer:bg-menu drawer:px-4 drawer:ring-0">
        {PROMISES.map(([icon, key]) => (
          <li key={key} className="flex items-center gap-3 text-[14px] leading-5 tracking-[0.01em] text-ink">
            <Icon name={icon} size={16} className="shrink-0 text-ink/[0.68]" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{t(key, { name })}</span>
          </li>
        ))}
      </ul>
    </ConnectWindow>
  );
}

const TICK_ROW = "flex min-h-11 w-full items-center gap-3 px-3.5 py-1.5 text-start text-[13px] font-medium leading-[18px] text-ink drawer:min-h-13 drawer:px-4 drawer:text-base has-[:enabled]:cursor-pointer has-[:enabled]:hover:bg-quiet";

export function SignInTogetherWindow({ together, onContinue, onClose }: { together: SignInTogether; onContinue: (also: string[]) => void; onClose: () => void }) {
  const { company, app, others } = together;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(together.ticked));
  const also = others.filter(({ id }) => ticked.has(id));
  const chosen = [app, ...also];
  const flip = (id: string) => setTicked((before) => new Set(before.has(id) ? [...before].filter((one) => one !== id) : [...before, id]));
  return (
    <ConnectWindow title={t("connectors.window.together.title", { company })} about={t("connectors.window.together.about")}
      mark={<TileStack size={ART_SIZE} under="var(--surface)" tiles={chosen.map((one) => ({ label: one.label, ...listingIcon(one) }))} />}
      action={chosen.length > 1 ? t("connectors.window.together.connect", { count: chosen.length }) : t("connectApps.connectApp", { name: app.label })}
      onContinue={() => onContinue(also.map(({ id }) => id))} onClose={onClose}>
      <div role="group" aria-label={t("connectors.window.together.title", { company })} className="mt-5 shrink-0 overflow-hidden rounded-[14px] py-1 inset-ring-[0.5px] inset-ring-ink/15 drawer:rounded-[16px] drawer:bg-menu drawer:py-0 drawer:inset-ring-0">
        {[app, ...others].map((one) => {
          const fixed = one === app;
          return (
            <label key={one.id} className={TICK_ROW}>
              <ServiceTile size={28} card={{ label: one.label, ...listingIcon(one) }} />
              <span className="min-w-0 flex-1 truncate">{one.label}</span>
              <Checkbox checked={fixed || ticked.has(one.id)} disabled={fixed} onCheckedChange={() => flip(one.id)} />
            </label>
          );
        })}
      </div>
    </ConnectWindow>
  );
}
