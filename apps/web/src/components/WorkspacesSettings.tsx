import { useState } from "react";
import { t } from "@/lib/i18n";
import { removePlace, usePlaces, type RailPlace } from "@/lib/places";
import { thisComputerPage } from "@/lib/place-setup";
import { Plus, Trash2 } from "../icons";
import { askConfirm } from "./ConfirmDialog";
import { openServerMenu, useWorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { NavRow, NoteRow } from "./ListRows";
import { Icon, type IconName } from "./Icon";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";

export function kindWord(kind: RailPlace["kind"]): string {
  if (kind === "computer") return window.duskDesktop?.platform === "darwin" ? t("settings.docs.ws.thisMac") : t("settings.docs.ws.thisComputer");
  return t("settings.docs.ws.server");
}

/** A server that never got a name shows its machine id (a container's or a cloud host's hex hostname): it reads as
 * what it is instead. */
export function placeTitle(name: string, kind: string): string {
  return /^[0-9a-f]{12,}$/i.test(name.trim()) ? kind : name;
}

export const KIND_ICON: Record<RailPlace["kind"], IconName> = { computer: "laptop", server: "server" };

/** What a place is, from the window's own word for it when there is no list of places to read. */
export function currentKind(current: { local?: boolean } | null): RailPlace["kind"] {
  return !current || current.local ? "computer" : "server";
}

/** One workspace: its icon in the row's leading slot, its name and what it is, then the remove button and "current"
 * or the switch pill, flush with the other rows' chevrons. */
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
        <span data-row-title="" className="block truncate text-[13px] leading-[18px] text-ink" title={title === place.name ? undefined : place.name}>{title}</span>
        {title !== kind && <span data-row-hint="" className="block truncate text-[12px] leading-4 text-ink-secondary">{kind}</span>}
      </span>
    </>
  );
  const status = current
    ? <span data-workspace-current="" className="flex h-7 shrink-0 items-center gap-1 px-2.5 text-[12px] leading-4 text-ink"><Icon name="check" size={12} />{t("connectedWorkspaces.current")}</span>
    : <span aria-hidden="true" className="flex h-7 shrink-0 items-center rounded-full bg-ink/[0.06] px-2.5 text-[12px] leading-4 text-ink">{t("connectedWorkspaces.switch")}</span>;
  return (
    <div data-workspace={place.kind} className="relative flex min-h-12 min-w-0 items-center gap-4 px-2.5 py-[9px]">
      {current
        ? <div className="flex min-w-0 flex-1 items-center gap-4" aria-current="true">{body}</div>
        : <button type="button" disabled={busy} onClick={onOpen} aria-label={t("settings.s2.servers.switchTo", { name: title })}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 text-start outline-none after:absolute after:inset-0 after:rounded-[12px] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus disabled:cursor-default disabled:opacity-60">
            {body}
          </button>}
      {onRemove && !current && (
        <button type="button" disabled={busy} onClick={onRemove} aria-label={t("settings.s2.servers.forget", { name: place.name })} title={t("settings.s2.servers.forget", { name: place.name })}
          className="relative z-10 -my-1 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-secondary outline-none hover:bg-ink/[0.06] hover:text-danger focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-45">
          <Trash2 size={13} aria-hidden="true" />
        </button>
      )}
      {status}
    </div>
  );
}

const LOCAL_PLACE = "local";

/** Whether this is the desktop app's window, which can always go back to This computer (never a browser, nor an app that
 * is only a remote client of another computer's). */
function desktopWindow(): boolean {
  return typeof window !== "undefined" && Boolean(window.duskDesktop?.workspaces?.open) && window.duskDesktop?.remoteClient?.active !== true;
}

/** The list with This computer always in it on the desktop app: a server's page gets no list from main, and
 * without this row its Settings showed only that place, with no way back here. */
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
    const bridge = window.duskDesktop?.workspaces;
    if (!bridge?.open || busy) return;
    setBusy(true); setError("");
    // an app from before any page could open This computer: its Server menu, which always lists it, instead
    const fallback = () => (place.id === LOCAL_PLACE ? openServerMenu(bridge) : Promise.reject(new Error("unavailable")));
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
    <SettingsGroup label={t("settings.docs.ws.title")} hint={t("settings.docs.ws.hint")} block="workspaces">
      <SettingsRows>
        {places.map((place) => (
          <WorkspaceRow key={place.id} place={place} busy={busy} onOpen={() => open(place)}
            onRemove={place.forget ? () => void remove(place) : undefined} />
        ))}
        {thisComputerPage() && <NavRow data-settings-open="add-workspace" icon={Plus} title={t("settings.docs.ws.add")} hint={t("settings.docs.ws.addHint")} onClick={onAdd} />}
        {(error || here.error) && <NoteRow tone="danger">{error || here.error}</NoteRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}
