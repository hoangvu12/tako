import type { RailPlace } from "../../../desktop/cloud-rail.mjs";
import { Laptop } from "../icons";
import { cn } from "@/lib/cn";
import { cloudColor, cloudColorFill } from "@/lib/cloud-look";
import { placeInitials } from "@/lib/places";

/** A place's mark at any size: a rounded square, its corners in step with its size. */
const tileRadius = (size: number) => Math.round(size * 0.3);

type MarkedPlace = Pick<RailPlace, "kind" | "name"> & { color: unknown };

export function PlaceMark({ place, size = 24 }: { place: MarkedPlace; size?: number }) {
  const color = cloudColor(place.color);
  return <span aria-hidden="true"
    className={cn("grid shrink-0 place-items-center font-semibold leading-none", color ? "text-white" : "bg-card text-ink")}
    style={{ width: size, height: size, borderRadius: tileRadius(size), fontSize: Math.round(size * 0.4), ...(color ? { background: cloudColorFill(color) } : {}) }}>
    {place.kind === "computer" ? <Laptop size={Math.round(size * 0.46)} strokeWidth={1.75} /> : placeInitials(place.name)}
  </span>;
}
