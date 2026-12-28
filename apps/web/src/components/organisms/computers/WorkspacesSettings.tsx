import { useState } from "react";
import { t } from "@/lib/i18n";
import { removePlace, usePlaces, type RailPlace } from "@/lib/places";
import { canAddOwnServer, pageIsOnThisComputer } from "@/lib/place-setup";
import { Plus } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { useWorkspacePlace } from "@/components/organisms/sidebar/DesktopWorkspaceSwitcher";
import { NavRow, NoteRow } from "@/components/molecules/ListRows";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";

export function kindWord(kind: RailPlace["kind"]): string {
  if (kind === "computer") return window.takoDesktop?.platform === "darwin" ? t("settings.docs.ws.thisMac") : t("settings.docs.ws.thisComputer");
  return t("settings.docs.ws.server");
}

export function placeTitle(name: string, kind: string): string {
  return /^[0-9a-f]{12,}$/i.test(name.trim()) ? kind : name;
}

export const KIND_ICON: Record<RailPlace["kind"], IconName> = { computer: "laptop", server: "server" };

export function currentKind(current: { local?: boolean } | null): RailPlace["kind"] {
  return (current ? current.local : pageIsOnThisComputer()) ? "computer" : "server";
}

function WorkspaceRow({ place, onOpen, onRemove, busy }: { place: RailPlace; onOpen: () => void; onRemove?: () => void; busy: boolean }) {
  const current = place.active === true;
  const kind = kindWord(place.kind);
  const title = placeTitle(place.name, kind);
  const body = (
    <>
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center">
        <Icon name={KIND_ICON[place.kind]} size={15} className="text-ink-secondary" />
      </span>
      <span className="min-w-0 flex-1">
        <span data-row-title="" className="block truncate text-label text-ink" title={title === place.name ? undefined : place.name}>{title}</span>
        {title !== kind && <span data-row-hint="" className="block truncate text-small text-ink-secondary">{kind}</span>}
      </span>
    </>
  );
  const status = current
    ? <span data-workspace-current="" className="flex h-7 shrink-0 items-center gap-1 text-label text-ink-secondary max-sm:text-lead"><Icon name="check" size={12} />{t("connectedWorkspaces.current")}</span>
    : <span aria-hidden="true" className="flex h-7 shrink-0 items-center rounded-full bg-fill px-3 text-label text-ink max-sm:text-lead">{t("connectedWorkspaces.switch")}</span>;
  return (
    <div data-workspace={place.kind} className="relative flex min-h-12 min-w-0 items-center gap-4 px-2.5 py-[9px]">
      {current
        ? <div className="flex min-w-0 flex-1 items-center gap-4" aria-current="true">{body}</div>
        : <Pressable disabled={busy} onClick={onOpen} aria-label={t("settings.s2.servers.switchTo", { name: title })}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 text-start outline-none after:absolute after:inset-0 after:rounded-[12px] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus disabled:cursor-default disabled:opacity-60">
            {body}
          </Pressable>}
      {status}
      {onRemove && !current && (
        <Button size="row" className="z-10" disabled={busy} onClick={onRemove} aria-label={t("vm.desktop.removeNamed", { name: place.name })}>{t("confirm.remove")}</Button>
      )}
    </div>
  );
}

const LOCAL_PLACE = "local";

function desktopWindow(): boolean {
  return typeof window !== "undefined" && Boolean(window.takoDesktop?.workspaces?.open);
}

export function withThisComputer(places: RailPlace[], desktop: boolean): RailPlace[] {
  if (!desktop || places.some((place) => place.kind === "computer")) return places;
  return [{ id: LOCAL_PLACE, name: kindWord("computer"), color: null, kind: "computer" }, ...places];
}

export function WorkspacesGroup({ onAdd }: { onAdd: () => void }) {
  const rail = usePlaces();
  const here = useWorkspacePlace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const places = withThisComputer(rail.places.length ? rail.places : [{
    id: "current", name: here.current?.name || kindWord(currentKind(here.current)), color: null, active: true,
    kind: currentKind(here.current),
  }], desktopWindow());

  const open = (place: RailPlace) => {
    const bridge = window.takoDesktop?.workspaces;
    if (!bridge?.open || busy) return;
    setBusy(true); setError("");
    const fallback = () => (place.id === LOCAL_PLACE ? bridge.menu() : Promise.reject(new Error("unavailable")));
    void bridge.open(place.id).catch(fallback).catch(() => setError(t("connectedWorkspaces.switchError"))).finally(() => setBusy(false));
  };
  const remove = async (place: RailPlace) => {
    if (busy || !await askConfirm({ art: <Icon name={KIND_ICON[place.kind]} size={24} className="text-ink-secondary" />, title: t("settings.docs.ws.removeTitle", { name: place.name }), body: t("settings.docs.ws.removeBody"), confirmLabel: t("confirm.remove"), tone: "neutral" })) return;
    setBusy(true); setError("");
    const outcome = await removePlace(place.id);
    if (outcome !== "removed") setError(t("settings.docs.ws.removeFailed", { name: place.name }));
    setBusy(false);
  };

  return (
    <SettingsGroup label={t("settings.docs.ws.title")} hint={places.length > 1 && t("settings.docs.ws.hint")} block="workspaces">
      <SettingsRows>
        {places.map((place) => (
          <WorkspaceRow key={place.id} place={place} busy={busy} onOpen={() => open(place)}
            onRemove={place.forget ? () => void remove(place) : undefined} />
        ))}
        {canAddOwnServer() && <NavRow data-settings-open="add-workspace" icon={Plus} title={t("settings.docs.ws.add")} hint={t("settings.docs.ws.addHint")} onClick={onAdd} />}
        {(error || here.error) && <NoteRow tone="danger">{error || here.error}</NoteRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}
