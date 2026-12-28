import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { TakoColor } from "../../../../../../../packages/shared/wire";
import { CardMap, type MapPin } from "./CardMap";
import type { Insets, Size } from "./geo";
import { Pressable } from "@/components/atoms/Pressable";

export interface MapTile {
  id: string;
  name: string;
  photo: ReactNode;
  lines: ReactNode;
  onOpen(): void;
}

const PICKED_MS = 900;
const NEUTRAL_PIN = "var(--color-accent)";

export function TileMap({ inChatSize, pins, tiles, tile, countLabel, label, botColor, clear }: {
  inChatSize: Size;
  pins: MapPin[];
  tiles: MapTile[];
  tile: Size;
  countLabel: string;
  label: string;
  botColor?: TakoColor;
  clear: Insets;
}) {
  const row = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState<string>();
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    if (picked === undefined) return;
    const done = setTimeout(() => setPicked(undefined), PICKED_MS);
    return () => clearTimeout(done);
  }, [picked]);
  const pick = (id: string) => {
    const shown = row.current!.querySelector<HTMLElement>(`[data-map-tile="${id}"]`)!;
    shown.scrollIntoView({ block: "nearest", inline: "center" });
    shown.focus({ preventScroll: true });
    setPicked(id);
  };
  return (
    <CardMap inChatSize={inChatSize} pins={pins} countLabel={countLabel} tint={botColor ? `var(--identity-${botColor})` : NEUTRAL_PIN} clear={clear} activeId={active} onPick={pick}>
      <ul ref={row} role="list" aria-label={label} className="absolute inset-x-0 bottom-0 flex gap-3 overflow-x-auto scroll-smooth p-3 [scrollbar-width:none] motion-reduce:scroll-auto">
        {tiles.map(({ id, name, photo, lines, onOpen }) => (
          <li key={id} style={{ width: tile.width }} className="shrink-0">
            <Pressable data-map-tile={id} onClick={onOpen} style={{ height: tile.height }}
              onPointerEnter={() => setActive(id)} onPointerLeave={() => setActive(undefined)} onFocus={() => setActive(id)} onBlur={() => setActive(undefined)}
              className={cn("relative flex w-full items-center gap-3 overflow-hidden rounded-[20px] bg-card pe-3 text-start shadow-[0_6px_6px_rgb(0_0_0/0.04),0_1px_2px_rgb(0_0_0/0.07)] transition-colors duration-[120ms]",
                "hover:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))] focus-visible:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]",
                "after:pointer-events-none after:absolute after:inset-0 after:rounded-[20px]", picked === id ? "after:shadow-[inset_0_0_0_2px_var(--color-ink)]" : "focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-ink)]")}>
              <span style={{ width: tile.height }} className="relative h-full shrink-0">{photo}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span dir="auto" title={name} className="truncate text-[14px] font-medium leading-5">{name}</span>
                {lines}
              </span>
            </Pressable>
          </li>
        ))}
      </ul>
    </CardMap>
  );
}
