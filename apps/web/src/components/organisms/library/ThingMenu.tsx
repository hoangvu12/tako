import { useState, type ReactNode } from "react";

import { Icon } from "@/components/atoms/icons/Icon";
import { Pressable } from "@/components/atoms/Pressable";
import { HoverCard, type HoverCardAnchor } from "@/components/molecules/HoverCard";
import { Menu, MenuContextTrigger, MenuTrigger } from "@/components/molecules/Menu";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import type { LoadedPreview } from "@/state/server-data/link-previews";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { nameOf, sentBy } from "./library-words";
import { ThingFace } from "./ThingFace";
import type { UsedThing } from "./use-thing";

const withMouseOnly = ({ ref, onPointerEnter, onPointerLeave, "aria-describedby": describedBy }: HoverCardAnchor<HTMLDivElement>) =>
  ({ ref, onPointerEnter, onPointerLeave, "aria-describedby": describedBy });

function Preview({ thing, page, pictureSrc, botName }: { thing: SentThing; page?: LoadedPreview; pictureSrc?: string; botName: string }) {
  const hasPicture = thing.kind === "picture" || thing.kind === "written-picture" || (thing.kind === "video" && thing.stored) || page?.image;
  return (
    <div data-library-preview="" className="w-[264px] overflow-hidden rounded-2xl bg-composer text-ink shadow-lg ring-[0.5px] ring-edge">
      {hasPicture ? <ThingFace thing={thing} page={page} pictureSrc={pictureSrc} className="aspect-[16/11] w-full" />
        : <div className="flex aspect-[16/8] items-center justify-center bg-fill"><ThingFace thing={thing} className="size-12 rounded-xl" /></div>}
      <div className="flex flex-col gap-0.5 px-3 pb-3 pt-2.5">
        <p dir="auto" className="m-0 line-clamp-3 text-body font-medium text-pretty wrap-anywhere">{nameOf(thing)}</p>
        {page?.description && <p dir="auto" className="m-0 line-clamp-3 text-label text-ink-secondary text-pretty wrap-anywhere">{page.description}</p>}
        <p className="m-0 mt-0.5 text-label text-ink-tertiary">{sentBy(thing, botName)}</p>
      </div>
    </div>
  );
}

export function ThingMenu({ thing, page, pictureSrc, used, botName, className, face, moreAt, children }: {
  thing: SentThing;
  page?: LoadedPreview;
  pictureSrc?: string;
  used: UsedThing;
  botName: string;
  className: string;
  face: string;
  moreAt: string;
  children: ReactNode;
}) {
  const isPhone = usePhoneLayout();
  const [isMenuOpen, setMenuOpen] = useState(false);
  const name = nameOf(thing);
  const content = (
    <Menu label={name} rows={used.menu} onOpenChange={setMenuOpen}>
      <MenuContextTrigger render={<Pressable aria-haspopup="menu" />} onClick={used.open} className={face}>{children}</MenuContextTrigger>
      <MenuTrigger
        aria-label={t("documents.menu", { title: name })}
        className={cn("tako-press absolute inline-flex size-6 items-center justify-center rounded-square opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 touch:hidden", moreAt)}
      >
        <Icon name="dots-3-horizontal" size={14} />
      </MenuTrigger>
    </Menu>
  );
  if (isPhone) return <div data-library-thing={thing.id} className={className}>{content}</div>;
  return (
    <HoverCard<HTMLDivElement> openAfterMs={350} closeAfterMs={60} side="left" isHeldBack={isMenuOpen} card={<Preview thing={thing} page={page} pictureSrc={pictureSrc} botName={botName} />}>
      {(anchor) => <div {...withMouseOnly(anchor)} data-library-thing={thing.id} className={className}>{content}</div>}
    </HoverCard>
  );
}
