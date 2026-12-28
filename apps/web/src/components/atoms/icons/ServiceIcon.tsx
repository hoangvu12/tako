import { useState } from "react";
import { cn } from "@/lib/cn";
import { siteIconUrl } from "@/lib/site-icon";

export interface AppCard {
  slug: string;
  label: string;
  blurb: string;
  logo: string | null;
  domain: string | null;
  included?: true;
}

export interface TileArt { label: string; logo?: string | null; domain?: string | null; image?: string; padded?: boolean; color?: string }

export const tileRadius = (size: number) => Math.round(size * 0.28);
const MARK_SHARE = 0.625;
const WHOLE_TILE_SCALE = 1.12;
const SHORT_NAME = /^[A-Z0-9]{2,4}$/;
const SHORT_NAME_FROM = 28;

export function ServiceTile({ card, size = 40, className }: { card: TileArt; size?: number; className?: string }) {
  const sources = [...new Set([card.image, card.logo, siteIconUrl(card.domain)])]
    .filter((source): source is string => Boolean(source));
  const sourcesKey = sources.join("\n");
  const [failure, setFailure] = useState({ key: sourcesKey, count: 0 });
  const failed = failure.key === sourcesKey ? failure.count : 0;
  const source = sources[failed];
  const whole = source === card.image && !card.padded;
  const named = SHORT_NAME.test(card.label) && size >= SHORT_NAME_FROM;
  const mark = size * (whole ? WHOLE_TILE_SCALE : MARK_SHARE);
  return (
    <span aria-hidden="true" style={{ width: size, height: size, borderRadius: tileRadius(size), fontSize: Math.round(size * (named ? 0.28 : 0.42)), ...(card.color && !source ? { backgroundColor: card.color, color: "#fff" } : {}) }}
      className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#fdfdfc] font-semibold leading-none text-[#1c1c1c] shadow-[inset_0_0_0_1px_var(--color-edge)]", className)}>
      {source
        ? <img key={source} src={source} alt="" draggable={false} loading="lazy" decoding="async" width={mark} height={mark} style={{ width: mark, height: mark }} className="max-w-none shrink-0 object-contain"
          onError={() => setFailure({ key: sourcesKey, count: failed + 1 })} />
        : named ? card.label : card.label.slice(0, 1).toUpperCase()}
    </span>
  );
}
