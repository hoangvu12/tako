import { useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "@/components/atoms/IconButton";
import { TextButton } from "@/components/atoms/TextButton";
import { Clock, CornerDownRight, Pencil, Trash2 } from "@/icons";

import type { SteerQueueReason } from "../../../../../../packages/shared/wire";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import { replySnippet } from "@/lib/replies";

const ATTACHMENT_TAG = /<attached-(?:image|file)\s/;

function queuedMessageLabel(text: string): string {
  return ATTACHMENT_TAG.test(text) ? replySnippet(text, 500) : text;
}

function QueuedLabel({ label }: { label: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth + 1);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [label]);
  return (
    <span ref={ref} dir="auto" className="min-w-0 flex-1 truncate text-[14px] text-ink" title={cut ? label : undefined}>
      {label}
    </span>
  );
}

export function composerCanSteerQueuedMessages(
  busy: boolean,
  locked: boolean,
  pendingCount: number,
  approvalPending = false,
): boolean {
  return busy && !locked && !approvalPending && pendingCount > 0;
}

export function QueuedComposerMessages({
  items,
  onSteer,
  steering = false,
  steerInterrupts = false,
  onCancel,
  onEdit,
}: {
  items: Array<{ queueId: string; text: string; runsAlone?: true; forwarded?: true; reason?: SteerQueueReason }>;
  onSteer?: () => void;
  steering?: boolean;
  steerInterrupts?: boolean;
  onCancel: (queueId: string) => void;
  onEdit?: (queueId: string) => void;
}) {
  const isPhone = usePhoneLayout();
  if (!items.length) return null;

  const reason = items.find((item) => item.reason)?.reason;
  const steerable = items.filter((item) => !item.runsAlone);
  const multiple = steerable.length > 1;
  const steerDescription = steerInterrupts
    ? multiple
      ? t("composer.queued.steerAllInterruptHint", { count: steerable.length })
      : t("composer.queued.steerInterruptHint")
    : multiple
      ? t("composer.queued.steerAllHint", { count: steerable.length })
      : t("composer.queued.steerHint");
  const count = items.length === 1
    ? t("composer.queued.regionOne")
    : t("composer.queued.regionMany", { count: items.length });
  const send = steerable.length > 0 && onSteer && (
    <TextButton busy={steering} busyLabel={t("composer.queued.steeringAria")} aria-label={steerDescription} title={steerDescription} onClick={onSteer}>
      <span className="flex items-center gap-1"><CornerDownRight size={13} aria-hidden="true" />{t(multiple ? "composer.queued.steerAll" : "composer.queued.steer")}</span>
    </TextButton>
  );
  const hasOwnLine = isPhone && send;

  return (
    <div
      className={cn("relative z-[1] mx-3 -mb-3 overflow-y-auto rounded-t-2xl border-[0.5px] border-b-0 border-ink/10 bg-composer pb-3", hasOwnLine ? "max-h-46" : "max-h-36")}
      aria-label={count}
      aria-live="polite"
    >
      {reason && (
        <p className="px-3 pt-2 text-[12px] text-ink-secondary">
          {t(reason === "home-offline" ? "server.queued.homeOffline" : "composer.queued.capacity")}
        </p>
      )}
      {hasOwnLine && (
        <div className="flex min-h-10 items-center justify-between gap-2 px-2.5">
          <span aria-hidden="true" className="min-w-0 truncate text-small text-ink-secondary">{count}</span>
          {send}
        </div>
      )}
      <ul className="divide-y divide-hairline/25" aria-label={t("composer.queued.list")}>
        {items.map((item, index) => {
          const label = queuedMessageLabel(item.text);
          return <li key={item.queueId} className="flex min-h-10 min-w-0 items-center gap-2 px-2.5 py-1.5">
            <Clock
              size={14}
              strokeWidth={1.8}
              className="shrink-0 text-ink-secondary"
              aria-hidden="true"
            />
            <QueuedLabel label={label} />
            {!hasOwnLine && item === steerable[0] && send}
            {onEdit && !item.forwarded && (
              <IconButton size="row" square label={t("composer.queued.editAria", { index: index + 1, count: items.length })} title={t("composer.queued.editTitle")} onClick={() => onEdit(item.queueId)}>
                <Pencil size={14} />
              </IconButton>
            )}
            <IconButton size="row" square label={t("composer.queued.deleteAria", { index: index + 1, count: items.length })} title={t("composer.queued.deleteTitle")} onClick={() => onCancel(item.queueId)}>
              <Trash2 size={14} />
            </IconButton>
          </li>;
        })}
      </ul>
    </div>
  );
}

