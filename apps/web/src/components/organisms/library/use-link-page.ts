import { useEffect, useRef, useState, type RefObject } from "react";

import { useLinkPreview, type LoadedPreview } from "@/state/server-data/link-previews";
import { isPersonalLink } from "../../../../../../packages/shared/link-preview";
import type { SentThing } from "../../../../../../packages/shared/sent-things";

export function useIsNear(place: RefObject<Element | null>): boolean {
  const [isNear, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setNear(true); }, { rootMargin: "200px 0px" });
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, [place]);
  return isNear;
}

export interface WithPage {
  place: RefObject<HTMLDivElement | null>;
  shown: SentThing;
  page: LoadedPreview | undefined;
}

export function useLinkPage(thing: SentThing): WithPage {
  const place = useRef<HTMLDivElement>(null), isNear = useIsNear(place);
  const mayBeRead = isNear && thing.kind === "link" && !isPersonalLink(new URL(thing.url));
  const page = useLinkPreview(mayBeRead ? thing.url : undefined);
  const shown = thing.kind === "link" && !thing.title && page?.title ? { ...thing, title: page.title } : thing;
  return { place, shown, page };
}
