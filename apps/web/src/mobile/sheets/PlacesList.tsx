import { useState, useEffect } from "react";
import { useReducedMotion, motion } from "motion/react";
import { Pencil, Trash2, MoreHorizontal } from "../../icons";
import { Pressable } from "@/components/atoms/Pressable";
import { createMenuController, SharedMenu, MenuRows, MenuTrigger } from "@/components/molecules/Menu";
import { rowCls } from "@/components/molecules/Row";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { PlaceStatus, Place } from "../connection/places";
import { haptic } from "../haptics";
import { dur, ease } from "../motion";
import { WorkingDots } from "@/components/atoms/tako/WorkingIndicator";
import { closesOnBack } from "../back-layers";

const DOT: Record<PlaceStatus, string> = {
  online: "bg-[var(--m-status-online,#34c759)] ring-[3px] ring-[var(--m-status-online-ring,rgb(52_199_89/0.18))]",
  offline: "border-[1.5px] border-ink/[0.34] bg-transparent",
};
const ROW_WITH_MENU = "flex min-h-[52px] min-w-0 flex-1 items-center gap-4 py-2 pl-4 pr-1 text-left";

type PlaceMenu = ReturnType<typeof createMenuController<Place>>;

export function PlacesList({ places, expected, opening, disabled, onChoose, onRename, onRemove }: {
  places: Place[] | null;
  expected: number;
  opening: string | null;
  disabled: boolean;
  onChoose: (place: Place) => void;
  onRename: (place: Place) => void;
  onRemove: (place: Place) => void;
}) {
  const reduced = useReducedMotion();
  const [drawnAtOnce] = useState(places !== null);
  const [menu] = useState(() => createMenuController<Place>());
  if (!places) return (
    <div role="status" aria-label={t("mobile.settings.placesLoading")}>
      {Array.from({ length: Math.max(expected, 1) }, (_, index) => (
        <div key={index} aria-hidden className={rowCls}>
          <span className="flex size-6 shrink-0 items-center justify-center"><span className="size-2 rounded-full bg-ink/[0.08]" /></span>
          <span className="h-4 rounded-full bg-ink/[0.06]" style={{ width: `${[46, 34, 40][index % 3]}%` }} />
        </div>
      ))}
    </div>
  );
  return (
    <>
      <motion.ul initial={drawnAtOnce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : dur.base, ease: ease.out }}>
        {places.map((place) => (
          <li key={place.id} className={cn(rowCls, "gap-0 p-0")}>
            <PlaceRow
              place={place}
              working={opening === place.id}
              disabled={disabled}
              onChoose={() => onChoose(place)}
              menu={menu}
            />
          </li>
        ))}
      </motion.ul>
      <SharedMenu controller={menu} label={menuLabel} align="end">
        {(place) => <PlaceActions onBack={menu.close} onRename={() => onRename(place)} onRemove={() => onRemove(place)} />}
      </SharedMenu>
    </>
  );
}

const STATUS_LABEL = { online: "mobile.settings.placeOnline", offline: "mobile.settings.placeOffline" } as const;
const menuLabel = ({ name }: Place) => t("mobile.settings.placeActions", { name });

function PlaceActions({ onBack, onRename, onRemove }: { onBack: () => void; onRename: () => void; onRemove: () => void }) {
  useEffect(() => closesOnBack(onBack), [onBack]);
  return (
    <MenuRows
      rows={[
        { key: "rename", label: t("mobile.settings.renamePlace"), icon: <Pencil size={16} />, onSelect: () => { haptic("pick"); onRename(); } },
        { key: "remove", label: t("mobile.settings.removePlace"), icon: <Trash2 size={16} />, startsGroup: true, danger: true, onSelect: () => { haptic("pick"); onRemove(); } },
      ]}
    />
  );
}

function PlaceRow({ place, working, disabled, onChoose, menu }: {
  place: Place;
  working: boolean;
  disabled: boolean;
  onChoose: () => void;
  menu: PlaceMenu;
}) {
  const content = <>
    <span aria-hidden data-place-status={place.status ?? ""} className="flex size-6 shrink-0 items-center justify-center">
      {place.status && <span className={`size-2 rounded-full transition-colors duration-200 ${DOT[place.status]}`} />}
    </span>
    <span className={`min-w-0 flex-1 truncate text-[16px] text-ink ${place.active ? "font-semibold" : "font-medium"}`}>{place.name}</span>
    {working ? <WorkingDots size={3} /> : place.status && <span className="shrink-0 text-lead text-ink-secondary">{t(STATUS_LABEL[place.status])}</span>}
  </>;
  return (
    <>
      {place.active
        ? <div data-testid="mobile-place" aria-current="true" className={ROW_WITH_MENU}>{content}</div>
        : <Pressable data-testid="mobile-place" disabled={disabled && !working} busy={working} onClick={onChoose} className={cn(ROW_WITH_MENU, "off:opacity-100")}>{content}</Pressable>}
      <MenuTrigger
        controller={menu}
        payload={place}
        data-no-press=""
        disabled={disabled}
        aria-label={menuLabel(place)}
        onClick={() => haptic("tap")}
        className="mobile-press -ml-1 mr-0.5 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-secondary disabled:opacity-40"
      >
        <MoreHorizontal size={18} aria-hidden />
      </MenuTrigger>
    </>
  );
}
