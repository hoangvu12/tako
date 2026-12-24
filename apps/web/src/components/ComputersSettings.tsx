import { Fragment, useState } from "react";
import { AnimatePresence } from "motion/react";

import { useComputers } from "@/lib/computers";
import { useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/store";
import type { ComputersView, NewComputer, SshLogin, WireComputer } from "../../../../packages/shared/computers";
import { Segmented } from "./bot-panel/rows";
import { BotDesktopRow, useBotDesktops } from "./BotDesktopRows";
import { OwnComputerRow } from "./DeviceBots";
import { FormDialog, FormField, ItemRow, NavRow, NoteRow } from "./ListRows";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { fieldLabelCls, textAreaCls, textFieldCls } from "./ui/GrokDialog";
import { Laptop, Plus } from "../icons";

const POLL_MS = 3_000;
const EMPTY: NewComputer = { kind: "ssh", login: "key", name: "", address: "", secret: "" };
const LOGINS: readonly SshLogin[] = ["key", "token", "password"];
const LOGIN_LABEL = { key: "settings.computers.loginKey", token: "settings.computers.loginToken", password: "settings.computers.loginPassword" } as const;
const EMPTY_E2B: NewComputer = { kind: "e2b", name: "E2B", address: "", secret: "" };

export function ComputersGroup() {
  const [computers, setComputers] = useComputers(POLL_MS);
  const devices = useDevices()?.devices ?? [];
  const desktops = useBotDesktops();
  const [adding, setAdding] = useState<NewComputer | null>(null);
  const [removing, setRemoving] = useState<WireComputer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!computers) return null;

  const open = (next: { adding?: NewComputer; removing?: WireComputer }) => { setAdding(next.adding ?? null); setRemoving(next.removing ?? null); setError(null); };
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      open({});
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  const add = () => run(async () => {
    const { computer } = await api<{ computer: WireComputer }>("/api/computers", { method: "POST", body: JSON.stringify(adding) });
    setComputers([...computers, computer]);
  });
  const remove = () => run(async () => {
    setComputers((await api<ComputersView>(`/api/computers/${removing!.id}`, { method: "DELETE" })).computers);
  });
  const field = (key: keyof NewComputer) => ({
    value: adding?.[key] ?? "", disabled: busy, className: textFieldCls,
    onChange: (event: { target: { value: string } }) => setAdding({ ...(adding ?? EMPTY), [key]: event.target.value }),
  });

  const aliases = new Set(computers.map((computer) => computer.alias));
  const elsewhere = desktops.desktops.filter((desktop) => !aliases.has(desktop.vpsAlias));
  return (
    <SettingsGroup label={t("settings.computers.title")} hint={t("settings.computers.hint")} block="computers">
      <SettingsRows>
        {devices.map((device) => <OwnComputerRow key={device.id} device={device} />)}
        {computers.map((computer) => (
          <Fragment key={computer.id}>
            <ItemRow data-computer-row={computer.id} icon={Laptop} title={computer.name} hint={computer.address === computer.name ? undefined : computer.address}>
              <button type="button" className="ui-button" aria-label={t("vm.desktop.removeNamed", { name: computer.name })} onClick={() => open({ removing: computer })}>{t("settings.computers.remove")}</button>
            </ItemRow>
            {desktops.desktops.filter((desktop) => desktop.vpsAlias === computer.alias).map((desktop) => <BotDesktopRow key={desktop.name} desktop={desktop} on={desktops} />)}
          </Fragment>
        ))}
        {elsewhere.map((desktop) => <BotDesktopRow key={`${desktop.vpsAlias}:${desktop.name}`} desktop={desktop} on={desktops} where={desktop.vpsAlias} />)}
        {desktops.problem && (
          <ItemRow title={desktops.problem} tone="warn">
            <button type="button" className="ui-button" onClick={() => void desktops.read()}>{t("vm.refresh")}</button>
          </ItemRow>
        )}
        {desktops.error && <NoteRow tone="danger">{desktops.error}</NoteRow>}
        {!devices.length && !computers.length && !elsewhere.length && <NoteRow>{t("settings.computers.empty")}</NoteRow>}
        <NavRow data-panel-action="add-computer" icon={Plus} title={t("settings.computers.add")} onClick={() => open({ adding: EMPTY })} />
        <NavRow data-panel-action="add-e2b" icon={Plus} title={t("settings.computers.addE2b")} hint={t("settings.computers.e2bHint")} onClick={() => open({ adding: EMPTY_E2B })} />
      </SettingsRows>
      <AnimatePresence>
        {adding?.kind === "e2b" && (
          <FormDialog key="add-e2b" data-panel-modal="add-e2b" title={t("settings.computers.addE2b")} description={t("settings.computers.e2bAddHint")}
            saveLabel={t("settings.computers.save")} busy={busy} error={error ?? undefined}
            canSave={Boolean(adding.name.trim() && adding.secret.trim())} onSave={add} onClose={() => open({})}>
            <FormField label={t("settings.computers.name")}><input autoFocus maxLength={60} {...field("name")} /></FormField>
            <FormField label={t("settings.computers.e2bKey")}><input type="password" spellCheck={false} autoComplete="off" placeholder="e2b_…" {...field("secret")} /></FormField>
          </FormDialog>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {adding && adding.kind !== "e2b" && (
          <FormDialog key="add" data-panel-modal="add-computer" title={t("settings.computers.add")} description={t("settings.computers.addHint")}
            saveLabel={t("settings.computers.save")} busy={busy} error={error ?? undefined}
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
            description={t(removing.kind === "e2b" ? "settings.computers.removeE2bHint" : "settings.computers.removeHint")} saveLabel={t("settings.computers.remove")} busy={busy} error={error ?? undefined}
            onSave={remove} onClose={() => open({})}>
            {null}
          </FormDialog>
        )}
      </AnimatePresence>
    </SettingsGroup>
  );
}
