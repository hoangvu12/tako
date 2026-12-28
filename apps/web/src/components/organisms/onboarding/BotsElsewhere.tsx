import { Fragment, useCallback, useEffect, useState } from "react";
import type { RailPlace } from "../../../../../desktop/cloud-rail.mjs";
import { Pressable } from "@/components/atoms/Pressable";
import { WindowDragStrip } from "@/components/organisms/app-frame/DesktopCapabilities";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { usePlaces } from "@/lib/places";
import { openPlaceSetup } from "@/lib/place-setup";
import {
  elsewhereScreen, emptyHere, macEmptyFrom, parseBotCounts, parseElsewhereView, setMacEmpty, type ElsewherePlace, type ElsewhereView,
} from "@/lib/bots-elsewhere";
import { useStore } from "@/state/store";
import { useAmbientAway } from "@/ambient/away";
import { ChevronRight, Plus } from "@/icons";
import { NavRow, RowIcon, RowText, rowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { Window } from "@/components/molecules/Window";
import { KIND_ICON, kindWord } from "@/components/organisms/computers/WorkspacesSettings";

const ROWS = "mt-6 [--group-border:0px] [--group-gap:2px] [--group-pad:6px] [--row-gap:16px] [--row-min:56px] [--row-radius:12px] [--row-x:12px] [--row-y:10px]";

function botWord(count: number): string {
  return count === 0 ? t("settings.logins.noBots") : count === 1 ? t("cloudSend.list.botOne") : t("cloudSend.list.bots", { count });
}

function listed(rail: RailPlace[], here: ElsewherePlace[]): RailPlace[] {
  if (rail.length) return rail;
  return [{ id: "local", name: kindWord("computer"), color: null, kind: "computer", active: true },
    ...here.map((place): RailPlace => ({ id: place.id, name: place.name, color: null, kind: "server" }))];
}

export function BotsElsewhere() {
  const { state } = useStore();
  const bridge = typeof window === "undefined" ? undefined : window.takoDesktop?.elsewhere;
  const rail = usePlaces();
  const [view, setView] = useState<ElsewhereView | null>(null);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const covered = state.appSettingsOpen;
  const [stayed, setStayed] = useState(false);
  const empty = state.hydrated === true && state.connected && emptyHere(state.bots);

  const load = useCallback(() => {
    if (!bridge) return;
    void bridge.state().then((raw) => setView(parseElsewhereView(raw)), () => setView(null));
    void bridge.counts().then((raw) => setCounts(parseBotCounts(raw)), () => setCounts({}));
  }, [bridge]);
  useEffect(() => {
    if (!empty) return;
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [empty, load]);

  const screen = stayed ? null : elsewhereScreen({ view, empty, counts });
  const from = macEmptyFrom({ view, empty, screen, counts });
  useEffect(() => { setMacEmpty(from); }, [from]);
  useEffect(() => () => setMacEmpty(null), []);
  useAmbientAway("places-hub", Boolean(screen));
  if (!screen || covered) return null;

  const stay = () => {
    void bridge?.stay().catch(() => {});
    setStayed(true);
  };
  const open = (id: string) => {
    if (opening) return;
    const workspaces = window.takoDesktop?.workspaces;
    const go = rail.places.some((place) => place.id === id) && workspaces?.open ? workspaces.open(id) : bridge?.open(id);
    if (!go) return;
    setOpening(id);
    setFailed(null);
    void Promise.resolve(go).then((said) => { if (said === false) setFailed(id); }, () => setFailed(id)).finally(() => setOpening(null));
  };
  const places = listed(rail.places, [screen.place, ...screen.others]);
  const ownHere = state.bots.filter((bot) => !bot.defaultBot && !bot.hidden).length;
  return (
    <PlacesHub
      places={places}
      counts={{ ...counts, ...Object.fromEntries(places.filter((place) => place.kind === "computer").map((place) => [place.id, ownHere])) }}
      lit={screen.place.id}
      opening={opening}
      failed={failed}
      onOpen={(id) => (places.find((place) => place.id === id)?.active ? stay() : open(id))}
      onAdd={() => openPlaceSetup()}
    />
  );
}

export function PlacesHub({ places, counts, lit, opening, failed, onOpen, onAdd }: {
  places: RailPlace[]; counts: Record<string, number>; lit: string; opening: string | null; failed: string | null;
  onOpen: (id: string) => void; onAdd: () => void;
}) {
  const busy = opening !== null;
  const counted = places.some((place) => !place.active && (counts[place.id] ?? 0) > 0);
  const holds = (place: RailPlace) => (counted ? (counts[place.id] ?? 0) > 0 : place.id === lit);
  return (
    <Window size="screen" aria-labelledby="elsewhere-title" aria-busy={busy || undefined} data-elsewhere="bots-on" dismissible={false} onClose={() => {}} className="flex-row overflow-y-auto">
      <WindowDragStrip />
      <div className="m-auto w-full max-w-[480px] px-6 py-12">
        <h1 id="elsewhere-title" className="px-3 text-[22px] font-semibold leading-snug text-ink">{t("elsewhere.pick.title")}</h1>
        <div className={ROWS}>
          <Rows>
            {places.map((place) => (
              <Fragment key={place.id}>
                <PlaceRow place={place} count={counts[place.id]} lit={holds(place) && !place.active}
                  opening={opening === place.id} busy={busy} onOpen={() => onOpen(place.id)} />
                {failed === place.id && !busy && (
                  <p role="alert" data-row-note="" className="pb-1.5 pl-[52px] pr-3 text-[12px] leading-4 text-danger [overflow-wrap:anywhere]">
                    {t("elsewhere.openFailed", { name: place.name })}
                  </p>
                )}
              </Fragment>
            ))}
            <NavRow data-settings-open="add-workspace" icon={Plus} title={t("settings.docs.ws.add")} hint={t("settings.docs.ws.addHint")} onClick={onAdd} />
          </Rows>
        </div>
      </div>
    </Window>
  );
}

function PlaceRow({ place, count, lit, opening, busy, onOpen }: {
  place: RailPlace; count: number | undefined; lit: boolean; opening: boolean; busy: boolean; onOpen: () => void;
}) {
  const hint = count === undefined ? (place.kind === "server" ? kindWord("server") : null) : botWord(count);
  const body = (
    <>
      <RowIcon icon={KIND_ICON[place.kind]} />
      <RowText title={place.name} hint={hint} />
    </>
  );
  return (
    <Pressable look="row" data-place-row={place.kind} data-lit={lit || undefined} disabled={busy && !opening} busy={opening}
      aria-label={[t("settings.s2.servers.switchTo", { name: place.name }), hint].filter(Boolean).join(" · ")} onClick={onOpen} className={cn(rowCls, lit && "bg-ink/[0.05] ready:hover:bg-ink/[0.075]", "off:opacity-60")}>
      {body}
      {opening
        ? <span className="shrink-0 text-[12px] leading-4 text-ink-secondary">{t("reconnect.opening")}</span>
        : <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />}
    </Pressable>
  );
}
