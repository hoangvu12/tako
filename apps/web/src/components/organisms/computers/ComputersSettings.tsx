import { Fragment, useState } from "react";
import { AnimatePresence } from "motion/react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useBotDesktops, useDesktopSaves, type BotDesktop } from "@/state/server-data/bot-desktops";
import { useAddedComputers, useComputerSaves } from "@/state/server-data/computers";
import type { NewComputer, SshLogin, WireComputer } from "../../../../../../packages/shared/computers";
import { Segmented } from "@/components/molecules/rows";
import { BotDesktopRow } from "./BotDesktopRows";
import { FormDialog, FormField, ItemRow, NavRow, NoteRow } from "@/components/molecules/ListRows";
import { MissingDevicesRow } from "@/components/molecules/MissingDevicesLine";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { ListNotRefreshed, UntilListed } from "@/components/molecules/UntilListed";
import { fieldLabelCls, textAreaCls, textFieldCls } from "@/components/molecules/GrokDialog";
import { Laptop, Plus } from "@/icons";

const EMPTY: NewComputer = { kind: "ssh", login: "key", name: "", address: "", secret: "" };
const LOGINS: readonly SshLogin[] = ["key", "token", "password"];
const LOGIN_LABEL = { key: "settings.computers.loginKey", token: "settings.computers.loginToken", password: "settings.computers.loginPassword" } as const;
const EMPTY_E2B: NewComputer = { kind: "e2b", name: "E2B", address: "", secret: "" };

export function ComputersGroup() {
  const listed = useAddedComputers(), computers = listed.value?.computers, saves = useComputerSaves();
  const desktopsListed = useBotDesktops(), view = desktopsListed.value, desktops = view?.instances ?? [], desktopSaves = useDesktopSaves();
  const [adding, setAdding] = useState<NewComputer | null>(null);
  const [removing, setRemoving] = useState<WireComputer | null>(null);
  const [isRefused, setIsRefused] = useState(false);
  const busy = saves.isAdding || (removing !== null && saves.isRemoving(removing.id));
  const notSaved = isRefused ? (removing ? saves.notRemoved(removing.id) : saves.notAdded) : undefined;

  const open = (next: { adding?: NewComputer; removing?: WireComputer }) => { setAdding(next.adding ?? null); setRemoving(next.removing ?? null); setIsRefused(false); };
  async function closeOnceSaved(saved: Promise<boolean>) {
    setIsRefused(false);
    if (await saved) open({});
    else setIsRefused(true);
  }
  const add = () => closeOnceSaved(saves.add(adding!));
  const remove = () => closeOnceSaved(saves.remove(removing!.id));
  const field = (key: keyof NewComputer) => ({
    value: adding?.[key] ?? "", disabled: busy, className: textFieldCls,
    onChange: (event: { target: { value: string } }) => setAdding({ ...(adding ?? EMPTY), [key]: event.target.value }),
  });

  const aliases = new Set(computers?.map((computer) => computer.alias));
  const elsewhere = computers ? desktops.filter((desktop) => !aliases.has(desktop.vpsAlias)) : [];
  const isLocked = desktops.some((desktop) => desktopSaves.doing(desktop));
  const problem = view ? (view.configured && !view.available ? view.problem ?? t("vm.err.vpsUnavailable") : null)
    : desktopsListed.failed ? friendlyError(desktopsListed.whyFailed, t("vm.err.vpsUnavailable")) : null;
  const isEmpty = computers?.length === 0 && !elsewhere.length;
  const row = (desktop: BotDesktop, where?: string) => <BotDesktopRow key={`${desktop.vpsAlias}:${desktop.name}`} desktop={desktop} saves={desktopSaves} isLocked={isLocked} where={where} />;
  return (
    <SettingsGroup label={t("settings.computers.title")} hint={t("settings.computers.hint")} block="computers" actions={<ListNotRefreshed of={listed.failed ? listed : desktopsListed} />}>
      <SettingsRows>
        {!computers && <UntilListed of={listed} />}
        {computers?.map((computer) => (
          <Fragment key={computer.id}>
            <ItemRow data-computer-row={computer.id} icon={Laptop} title={computer.name} hint={computer.address === computer.name ? undefined : computer.address}>
              <button type="button" className="ui-button" aria-label={t("vm.desktop.removeNamed", { name: computer.name })} onClick={() => open({ removing: computer })}>{t("settings.computers.remove")}</button>
            </ItemRow>
            {desktops.filter((desktop) => desktop.vpsAlias === computer.alias).map((desktop) => row(desktop))}
          </Fragment>
        ))}
        {elsewhere.map((desktop) => row(desktop, desktop.vpsAlias))}
        {view?.missingDevices?.length ? <MissingDevicesRow devices={view.missingDevices} /> : null}
        {problem && (
          <ItemRow title={problem} tone="warn">
            <button type="button" className="ui-button" onClick={() => void desktopsListed.askAgain()}>{t("vm.refresh")}</button>
          </ItemRow>
        )}
        {isEmpty && (view || desktopsListed.failed ? <NoteRow>{t("settings.computers.empty")}</NoteRow> : <UntilListed of={desktopsListed} />)}
        <NavRow data-panel-action="add-computer" icon={Plus} title={t("settings.computers.add")} onClick={() => open({ adding: EMPTY })} />
        <NavRow data-panel-action="add-e2b" icon={Plus} title={t("settings.computers.addE2b")} hint={t("settings.computers.e2bHint")} onClick={() => open({ adding: EMPTY_E2B })} />
      </SettingsRows>
      <AnimatePresence>
        {adding?.kind === "e2b" && (
          <FormDialog key="add-e2b" data-panel-modal="add-e2b" title={t("settings.computers.addE2b")} description={t("settings.computers.e2bAddHint")}
            saveLabel={t("settings.computers.save")} busy={busy} error={notSaved}
            canSave={Boolean(adding.name.trim() && adding.secret.trim())} onSave={add} onClose={() => open({})}>
            <FormField label={t("settings.computers.name")}><input autoFocus maxLength={60} {...field("name")} /></FormField>
            <FormField label={t("settings.computers.e2bKey")}><input type="password" spellCheck={false} autoComplete="off" placeholder="e2b_…" {...field("secret")} /></FormField>
          </FormDialog>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {adding && adding.kind !== "e2b" && (
          <FormDialog key="add" data-panel-modal="add-computer" title={t("settings.computers.add")} description={t("settings.computers.addHint")}
            saveLabel={t("settings.computers.save")} busy={busy} error={notSaved}
            canSave={Boolean(adding.name.trim() && adding.address.trim() && adding.secret.trim())} onSave={add} onClose={() => open({})}>
            <FormField label={t("settings.computers.name")}><input autoFocus maxLength={60} {...field("name")} /></FormField>
            <div className="flex flex-col gap-1">
              <span className={fieldLabelCls}>{t("settings.computers.login")}</span>
              <Segmented attr="data-computer-login" label={t("settings.computers.login")} value={adding.login ?? "key"}
                onChange={(login) => setAdding({ ...adding, login, secret: "" })}
                options={LOGINS.map((value) => ({ value, label: t(LOGIN_LABEL[value]), disabled: busy }))} />
            </div>
            <FormField label={t("settings.computers.address")}>
              <input placeholder={adding.login === "token" ? "203.0.113.7:2222" : "ubuntu@203.0.113.7:22"} spellCheck={false} {...field("address")} />
            </FormField>
            {adding.login === "token" || adding.login === "password" ? (
              <FormField label={t(adding.login === "token" ? "settings.computers.token" : "settings.computers.password")}>
                <input type="password" spellCheck={false} autoComplete="off" {...field("secret")} />
              </FormField>
            ) : (
              <FormField label={t("settings.computers.key")}>
                <textarea rows={5} spellCheck={false} autoComplete="off" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" {...field("secret")} className={`${textAreaCls} font-mono text-[12px]`} />
              </FormField>
            )}
          </FormDialog>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {removing && (
          <FormDialog key="remove" data-panel-modal="remove-computer" title={t("settings.computers.removeTitle", { name: removing.name })}
            description={t(removing.kind === "e2b" ? "settings.computers.removeE2bHint" : "settings.computers.removeHint")} saveLabel={t("settings.computers.remove")} busy={busy} error={notSaved}
            onSave={remove} onClose={() => open({})}>
            {null}
          </FormDialog>
        )}
      </AnimatePresence>
    </SettingsGroup>
  );
}
