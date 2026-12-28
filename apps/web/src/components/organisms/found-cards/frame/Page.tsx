import type { ComponentProps, ReactNode } from "react";
import { ArrowLeft } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { Button } from "@/components/atoms/Button";
import type { Rating } from "../../../../../../../packages/shared/cards/card";
import { Photo } from "./Photo";
import { reviewsText } from "./rating";
import { Score } from "./Score";

export const RESULTS_GRID = "mx-auto grid max-w-[828px] grid-cols-2 gap-3 @[600px]:grid-cols-[repeat(auto-fill,minmax(176px,1fr))] @[600px]:gap-x-5 @[600px]:gap-y-7";

const BACK_ARROW = <ArrowLeft className="rtl:rotate-180" />;

export function Page({ back, photo, children }: { back?: { label: string; go(): void }; photo?: ReactNode; children: ReactNode }) {
  return (
    <article className="mx-auto flex w-full min-w-0 max-w-[912px] flex-col gap-4">
      {back && <Button icon={BACK_ARROW} onClick={back.go} className="self-start">{back.label}</Button>}
      <div className="flex min-w-0 flex-col gap-4 @[640px]:grid @[640px]:grid-cols-[468fr_minmax(280px,380fr)] @[640px]:items-start @[640px]:gap-8">
        {photo}
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
    </article>
  );
}

export function NarrowPage({ children }: { children: ReactNode }) {
  return <article className="mx-auto flex w-full min-w-0 max-w-[680px] flex-col gap-4">{children}</article>;
}

export function PagePhoto(photo: Pick<ComponentProps<typeof Photo>, "src" | "fit" | "missing">) {
  return <Photo {...photo} className="aspect-[4/3] w-full rounded-[16px]" />;
}

export function PageTitle({ children }: { children: string }) {
  return <h2 dir="auto" className="break-words text-[26px] font-semibold leading-8">{children}</h2>;
}

export function NarrowTitle({ children }: { children: string }) {
  return <h2 dir="auto" className="break-words text-heading font-semibold">{children}</h2>;
}

export function PagePrice({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn("text-heading font-medium tabular-nums", className)}>{children}</p>;
}

export function PageNote({ children }: { children: string }) {
  return <p dir="auto" className="rounded-[16px] bg-fill px-4 py-3.5 text-body">{children}</p>;
}

export function Reviewed({ rating }: { rating: Rating }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-label text-ink-secondary">
      <Score rating={rating} />{rating.count !== undefined && <span aria-hidden="true">{reviewsText(rating.count)}</span>}
    </span>
  );
}

export function OpenPage({ url }: { url: string }) {
  return <Button size="card" opensOutside onClick={() => void openExternalLink(url)}>{t("cards.openPage")}</Button>;
}
