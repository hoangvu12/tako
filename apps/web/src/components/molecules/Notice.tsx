import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { BusyButtonProps } from "@/components/atoms/BusyButton";
import { Button, type ButtonSize } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { Spinner } from "@/components/atoms/Spinner";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ErrorDetailsCopy } from "./ErrorDetailsCopy";

export type NoticeTone = "info" | "reached" | "danger";

export type NoticeAction = Omit<BusyButtonProps, "className" | "busyLabel"> & {
  label: string;
  [mark: `data-${string}`]: string | undefined;
} & ({ busyLabel?: string; otherLabels?: undefined } | { busyLabel?: undefined; otherLabels: readonly string[] });

interface NoticeProps {
  tone?: NoticeTone;
  icon?: IconName;
  title?: ReactNode;
  details?: string;
  isWorking?: boolean;
  children?: ReactNode;
  actions?: readonly NoticeAction[];
  dismissLabel?: string;
  onDismiss?: () => void;
}

function Mark({ tone, icon, isWorking }: Required<Pick<NoticeProps, "tone">> & Pick<NoticeProps, "icon" | "isWorking">) {
  const isRed = tone === "danger" || tone === "reached";
  return (
    <div aria-hidden="true" className={cn("flex size-5 shrink-0 items-center justify-center", isRed ? "text-danger" : "text-ink-secondary")}>
      {isWorking ? <Spinner /> : <Icon name={icon ?? (isRed ? "exclamation-circle" : "info")} size={16} />}
    </div>
  );
}

const WORDS_AT_THE_EDGE = { lines: "-start-3", tight: "-start-2.5 touch:-start-3" } as const;

function useFirstsOfLaterLines(row: RefObject<HTMLElement | null>) {
  const [firsts, setFirsts] = useState("");
  useLayoutEffect(() => {
    const buttons = row.current;
    if (!buttons || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const all = [...buttons.children] as HTMLElement[];
      setFirsts(all.flatMap((button, index) => index > 0 && button.offsetTop >= all[index - 1]!.offsetTop + all[index - 1]!.offsetHeight ? [index] : []).join());
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(buttons);
    return () => observer.disconnect();
  }, [row]);
  return firsts.split(",").filter(Boolean).map(Number);
}

function ActionButtons({ row, actions, size, className }: { row: RefObject<HTMLDivElement | null>; actions: readonly NoticeAction[]; size: ButtonSize & keyof typeof WORDS_AT_THE_EDGE; className: string }) {
  const firsts = useFirstsOfLaterLines(row);
  return (
    <div ref={row} className={cn("flex flex-wrap gap-1.5 touch:gap-y-4", className)}>
      {actions.map(({ label, otherLabels, busyLabel, ...button }, index) => {
        const place = {
          size, look: index === 0 ? "secondary" : "quiet", "data-shows-focus": button.autoFocus ? "" : undefined,
          className: firsts.includes(index) ? WORDS_AT_THE_EDGE[size] : undefined,
        } as const;
        return otherLabels
          ? <Button key={otherLabels[0]} {...button} {...place}><SteadyLabel words={[label, ...otherLabels]}>{label}</SteadyLabel></Button>
          : <Button key={label} {...button} {...place} busyLabel={busyLabel}>{label}</Button>;
      })}
    </div>
  );
}

function useStandsUnder(words: RefObject<HTMLElement | null>, buttons: RefObject<HTMLElement | null>, isWatching: boolean) {
  const [standsUnder, setStandsUnder] = useState(false);
  useLayoutEffect(() => {
    const above = words.current, below = buttons.current;
    if (!isWatching || !above || !below || typeof ResizeObserver === "undefined") return setStandsUnder(false);
    const measure = () => setStandsUnder(below.offsetTop >= above.offsetTop + above.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(above);
    observer.observe(below);
    return () => observer.disconnect();
  }, [words, buttons, isWatching]);
  return standsUnder;
}

export function Notice({ tone = "info", icon, title, details, isWorking, children, actions = [], dismissLabel = t("chat.error.dismiss"), onDismiss }: NoticeProps) {
  const isCard = title !== undefined && Boolean(details || children || actions.length);
  const lineWords = useRef<HTMLSpanElement>(null), buttons = useRef<HTMLDivElement>(null);
  const isTallLine = useStandsUnder(lineWords, buttons, !isCard && actions.length > 0);
  const isTall = isCard || isTallLine;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      data-notice-tone={tone}
      className={cn("flex gap-2.5 rounded-window border border-transparent bg-(--color-notice) px-3 text-start text-label text-ink max-sm:text-body",
        isTall ? "items-start py-2.5" : "min-h-8 items-center py-[3px] touch:min-h-12 touch:py-[5px]")}
    >
      <Mark tone={tone} icon={icon} isWorking={isWorking} />
      {isCard ? (
        <div className="min-w-0 flex-1 break-words">
          <div className="font-medium">{title}</div>
          {details && <ErrorDetailsCopy details={details} />}
          {children && <div dir="auto" className="text-ink-secondary">{children}</div>}
          {actions.length > 0 && <ActionButtons row={buttons} actions={actions} size="lines" className="mt-1.5 items-center" />}
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
          <span ref={lineWords} dir="auto" className={cn("min-w-0 flex-[1_1_8rem] break-words text-pretty", !isTallLine && "py-[3px]", tone === "info" && "text-ink-secondary")}>{title ?? children}</span>
          {actions.length > 0 && <ActionButtons row={buttons} actions={actions} size="tight" className="max-w-full" />}
        </div>
      )}
      {onDismiss && <IconButton size="tight" label={dismissLabel} onClick={onDismiss} className={isTall ? "-my-0.5" : undefined}><Icon name="close" size={14} /></IconButton>}
    </div>
  );
}
