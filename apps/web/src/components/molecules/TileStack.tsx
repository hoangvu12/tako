import { ServiceTile, type TileArt } from "@/components/atoms/icons/ServiceIcon";
import { t } from "@/lib/i18n";

const SHOWN = 4;
const OVERLAP = 0.3;

export function TileStack({ tiles, size, under }: { tiles: readonly TileArt[]; size: number; under: string }) {
  const more = tiles.length - SHOWN;
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      {tiles.slice(0, SHOWN).map((tile, index) => (
        <span key={tile.label} className="relative flex" style={{ marginInlineStart: index ? -size * OVERLAP : 0, borderRadius: size * 0.28, boxShadow: `0 0 0 2px ${under}` }}><ServiceTile size={size} card={tile} /></span>
      ))}
      {more > 0 && <span className="ms-2 text-[13px] leading-[18px] tabular-nums text-ink/[0.68]">{t("checkIn.reads.more", { count: more })}</span>}
    </span>
  );
}
