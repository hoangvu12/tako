import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/atoms/Button";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { NotRefreshed, PageNotLoaded } from "@/components/molecules/LoadFailed";
import { Card, RowSection } from "@/components/molecules/RowGroup";
import { SearchField } from "@/components/molecules/SearchField";
import { AttachmentPreviewDialog } from "@/components/organisms/picture-viewer/ImagePreviewDialog";
import { canReceive } from "@/components/organisms/forward/forward-message";
import { activeLocale, t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { useRelativeNow } from "@/lib/use-relative-now";
import { shortAge } from "@/lib/short-age";
import type { LocaleKey } from "@/locales";
import { useLibrary, WHOLE_LIBRARY, type LibraryLook } from "@/state/server-data/library";
import { useStore, type Bot } from "@/state/store";
import { SENT_FILTERS, type SentFilter, type SentThing } from "../../../../../../packages/shared/sent-things";
import { daysOf, type Days } from "./library-words";
import { pictureOf } from "./thing-picture";
import { LinkCard } from "./LinkCard";
import { ThingRow } from "./ThingRow";
import { ThingTile } from "./ThingTile";
import type { Shelf } from "./use-thing";

const FILTER_LABEL: Record<SentFilter, LocaleKey> = {
  all: "botPanel.library.all", pages: "botPanel.library.pages", media: "botPanel.library.media", links: "botPanel.library.links", files: "botPanel.library.files",
};
const NONE_YET: Record<SentFilter, LocaleKey> = {
  all: "botPanel.library.nothing", pages: "botPanel.library.noPages", media: "botPanel.library.noMedia", links: "botPanel.library.noLinks", files: "botPanel.library.noFiles",
};
const DAYS: Record<Days, LocaleKey> = { today: "botPanel.library.today", week: "botPanel.library.week", older: "botPanel.library.older" };
const NEAR_THE_END = "600px 0px";

const lookedAt = new Map<string, LibraryLook>();

function useLook(botId: string) {
  const [look, setLook] = useState(() => lookedAt.get(botId) ?? WHOLE_LIBRARY);
  const change = (next: LibraryLook) => {
    lookedAt.set(botId, next);
    setLook(next);
  };
  return [look, change] as const;
}

function MoreBelow({ onSeen }: { onSeen: () => void }) {
  const end = useRef<HTMLDivElement>(null), seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) seen.current(); }, { rootMargin: NEAR_THE_END });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, []);
  return <div ref={end} aria-hidden="true" className="h-px" />;
}

function useSameThings(things: SentThing[]): SentThing[] {
  const before = useRef(new Map<string, SentThing>());
  return useMemo(() => {
    const same = things.map((thing) => {
      const kept = before.current.get(thing.id);
      return kept && JSON.stringify(kept) === JSON.stringify(thing) ? kept : thing;
    });
    before.current = new Map(same.map((thing) => [thing.id, thing]));
    return same;
  }, [things]);
}

const NO_THINGS: SentThing[] = [];

function Group({ label, things, filter, shelf, now, pinFailed }: { label: string; things: SentThing[]; filter: SentFilter; shelf: Shelf; now: number; pinFailed(id: string): string | undefined }) {
  if (!things.length) return null;
  if (filter === "links") return <RowSection label={label}><div className="flex flex-col gap-2">{things.map((thing) => thing.kind === "link" && <LinkCard key={thing.id} thing={thing} shelf={shelf} age={shortAge(thing.at, now)} pinProblem={pinFailed(thing.id)} />)}</div></RowSection>;
  if (filter !== "media") return <Card label={label}>{things.map((thing) => <ThingRow key={thing.id} thing={thing} shelf={shelf} age={shortAge(thing.at, now)} pinProblem={pinFailed(thing.id)} pictureSrc={pictureOf(thing)?.src} />)}</Card>;
  return <RowSection label={label}><div className="grid grid-cols-3 gap-1">{things.map((thing) => <ThingTile key={thing.id} thing={thing} shelf={shelf} pinProblem={pinFailed(thing.id)} pictureSrc={pictureOf(thing)?.src} />)}</div></RowSection>;
}

function Pictures({ things, first, onClose }: { things: SentThing[]; first: string; onClose: () => void }) {
  const [images] = useState(() => things.flatMap((thing) => {
    const picture = pictureOf(thing);
    return picture ? [{ ...picture, id: thing.id }] : [];
  }));
  const at = images.findIndex(({ id }) => id === first);
  return <AttachmentPreviewDialog image={images[at]!} images={images} initialIndex={at} onClose={onClose} />;
}

function Things({ bot }: { bot: Bot }) {
  const [look, setLook] = useLook(bot.id);
  const { shown, isAnswered, failed, askAgain, pin, pinFailed } = useLibrary(bot.id, look);
  const [openedPicture, showPicture] = useState<string | null>(null);
  const isOffline = Boolean(useOtherDevice()?.offline), hasBotToForwardTo = useStore().state.bots.some(canReceive(bot.id)) && !isOffline;
  const now = useRelativeNow(), { filter, typed, pieces } = look, words = typed.trim();
  const newestPin = useRef(pin);
  newestPin.current = pin;
  const locale = activeLocale(), stablePin = useCallback((thing: SentThing) => newestPin.current(thing), []);
  const shelf = useMemo((): Shelf => ({ bot: { id: bot.id, name: bot.name }, locale, words, hasBotToForwardTo, pin: stablePin, showPicture }), [bot.id, bot.name, locale, words, hasBotToForwardTo, stablePin]);
  const pinned = useSameThings(shown?.pinned ?? NO_THINGS), things = useSameThings(shown?.things ?? NO_THINGS);

  if (!shown) return failed ? <PageNotLoaded askAgain={askAgain} className="py-10">{t("botPanel.library.failed")}</PageNotLoaded> : <div aria-busy="true" className="h-32" />;
  if (shown.isEmpty) return <EmptyNote tako={{ look: "plain" }} title={t("botPanel.library.nothing")}>{t("botPanel.library.nothingHint", { name: bot.name })}</EmptyNote>;

  const { hasMore } = shown, isNothingFound = isAnswered && !pinned.length && !things.length;
  const ofDays = (days: Days) => things.filter(({ at }) => daysOf(at, now) === days);
  return (
    <div data-panel-library="" className="flex flex-col">
      <SearchField label={t("sidebar.search")} value={typed} onChange={(next) => setLook({ filter, typed: next, pieces: 1 })} />
      <SegmentedControl
        label={t("botPanel.library.kinds")} width="equal" value={filter} className="mt-2.5"
        options={SENT_FILTERS.map((value) => ({ value, label: t(FILTER_LABEL[value]) }))}
        onValueChange={(next) => setLook({ filter: next, typed, pieces: 1 })}
      />
      {failed && <div className="flex justify-end pt-2"><NotRefreshed of={{ value: shown, failed, askAgain }} /></div>}
      {isNothingFound && (words
        ? <EmptyNote title={t("botPanel.library.noneFound", { query: words })} action={<Button onClick={() => setLook({ filter, typed: "", pieces: 1 })}>{t("botPanel.memory.clearSearch")}</Button>} />
        : <EmptyNote title={t(NONE_YET[filter])} />)}
      <Group label={t("sidebar.section.pinned")} things={pinned} filter={filter} shelf={shelf} now={now} pinFailed={pinFailed} />
      {(["today", "week", "older"] as const).map((days) => <Group key={days} label={t(DAYS[days])} things={ofDays(days)} filter={filter} shelf={shelf} now={now} pinFailed={pinFailed} />)}
      {isAnswered && hasMore && <MoreBelow key={pieces} onSeen={() => setLook({ filter, typed, pieces: pieces + 1 })} />}
      {openedPicture && <Pictures things={[...pinned, ...things]} first={openedPicture} onClose={() => showPicture(null)} />}
    </div>
  );
}

export const LibraryTab = ({ bot }: { bot: Bot }) => <div data-panel-tabpanel="library"><Things bot={bot} /></div>;
