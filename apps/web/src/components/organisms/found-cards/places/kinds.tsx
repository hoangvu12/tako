import type { ReactNode, SVGProps } from "react";
import { Compass, Film, MapPin, Palette, Store, type GlyphIcon } from "@/icons";
import { glyph } from "@/icons/glyph";
import { t } from "@/lib/i18n";
import type { Place, PlaceCategory } from "../../../../../../../packages/shared/cards/places";

const drawn = (slug: string, art: ReactNode): GlyphIcon => glyph(slug, (props: SVGProps<SVGSVGElement>) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={16} height={16} viewBox="0 0 16 16" fill="none" {...props}>
    <g stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">{art}</g>
  </svg>
));

const Cutlery = drawn("place-food", <path d="M4.25 1.75v3.5a1.75 1.75 0 0 0 3.5 0v-3.5M6 1.75v12.5M11.5 14.25V1.75c-1.5 1-2.25 2.75-2.25 5.5h2.25" />);
const Cup = drawn("place-cafe", <path d="M2.75 6.25h8.5v3.25a4.25 4.25 0 0 1-8.5 0zM11.25 7.25h1a1.75 1.75 0 0 1 0 3.5h-1.2M5.5 1.75v1.75M8.5 1.75v1.75" />);
const Glass = drawn("place-bar", <path d="M3 2.25h10l-5 6zM8 8.25v5.5M5.25 13.75h5.5" />);
const Columns = drawn("place-museum", <path d="M1.75 6.25 8 2.25l6.25 4zM3.75 6.5v5.25M6.6 6.5v5.25M9.4 6.5v5.25M12.25 6.5v5.25M1.75 13.75h12.5" />);
const Castle = drawn("place-landmark", <path d="M2.75 14.25v-10h2v2h2v-2h2.5v2h2v-2h2v10zM6.5 14.25v-2.5a1.5 1.5 0 0 1 3 0v2.5" />);
const Tree = drawn("place-park", <path d="M8 14.25V9.75M8 1.75a3.25 3.25 0 0 0-3.1 4.25 2.75 2.75 0 0 0 .6 5.25h5a2.75 2.75 0 0 0 .6-5.25A3.25 3.25 0 0 0 8 1.75" />);
const Bed = drawn("place-lodging", <path d="M1.75 13.25v-9.5M1.75 10.25h12.5v3M14.25 10.25v-1.5a2 2 0 0 0-2-2h-5v3.5M4.5 7.75h.01" />);

const ICONS: Record<PlaceCategory, GlyphIcon> = {
  food: Cutlery, cafe: Cup, bar: Glass, museum: Columns, arts: Palette, landmark: Castle, park: Tree,
  shopping: Store, lodging: Bed, entertainment: Film, transit: Compass, other: MapPin,
};

export const kindIcon = ({ category = "other" }: Place): GlyphIcon => ICONS[category];

const words = (): Record<PlaceCategory, string | undefined> => ({
  food: t("cards.places.kind.food"), cafe: t("cards.places.kind.cafe"), bar: t("cards.places.kind.bar"), museum: t("cards.places.kind.museum"),
  arts: t("cards.places.kind.arts"), landmark: t("cards.places.kind.landmark"), park: t("cards.places.kind.park"), shopping: t("cards.places.kind.shopping"),
  lodging: t("cards.places.kind.lodging"), entertainment: t("cards.places.kind.entertainment"), transit: t("cards.places.kind.transit"), other: undefined,
});

export const kindWord = ({ label, category = "other" }: Place): string | undefined => label ?? words()[category];
