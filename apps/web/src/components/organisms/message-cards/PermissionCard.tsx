import { useState, type ReactNode } from "react";
import { cardKind } from "../../../../../../packages/shared/kinds-of";
import { allowAllNames } from "@/lib/allow-all";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format-time";
import { t, tFromServer } from "@/lib/i18n";
import { allowTitle, pickAlways, useAlwaysPicked } from "@/lib/permission-card";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore, type Bot, type OptionCardData } from "@/state/store";
import { ChevronDown, Clock, ShieldCheck, TriangleAlert } from "@/icons";
import type { AllowAll } from "./AllowAllMenu";
import { barFor } from "./AnsweredBar";
import { AskDetail, CARD_BUTTON_MD, CardTitlebar, cardPrimary, cardTertiary } from "./AskCard";
import type { Pending } from "./PendingApproval";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";

export function PausedByRule({ rule }: { rule: string }) {
  const [before, after] = t("permCard.pausedBy", { rule: "\u0000" }).split("\u0000");
  return (
    <span data-paused-by-rule="">
      {" "}{before}
      <span tabIndex={0} title={rule} className="cursor-help rounded-[4px] text-ink underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("permCard.askFirstRule")}</span>
      {after}
    </span>
  );
}

export function WhyStopped({ why, className }: { why: string; className?: string }) {
  return (
    <p data-permission-why="" className={cn("flex items-start gap-2 text-[14px] leading-5 text-ink", className)}>
      <TriangleAlert size={14} fill="currentColor" aria-hidden="true" className="mt-[3px] shrink-0 text-warning" />
      <span dir="auto" className="max-h-[100px] min-w-0 overflow-y-auto break-words">{why}</span>
    </p>
  );
}

export function WaitsUntil({ at }: { at: number }) {
  return (
    <span data-waits-until="" className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary">
      <Clock size={14} aria-hidden="true" className="shrink-0" />
      {t("permCard.waitsUntil", { time: formatTime(at) })}
    </span>
  );
}

export function RuleToBeSaved({ rule, className }: { rule: string; className?: string }) {
  return (
    <div data-rule-to-save="" className={className}>
      <p className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-tertiary">
        <ShieldCheck size={14} aria-hidden="true" className="shrink-0" />
        {t("permCard.always.adding")}
      </p>
      <p dir="auto" className="break-words text-[14px] leading-5 text-ink">{rule}</p>
    </div>
  );
}

export function useRuleOffer(card: OptionCardData, requestId: string) {
  const person = useOwnerOrAdmin() !== false;
  const picked = useAlwaysPicked(requestId);
  const offer = person && !card.ruleSaved ? card.ruleOffer : undefined;
  const always = picked && Boolean(offer);
  const ways: MenuRow[] = offer ? [
    { key: "once", label: t("approval.action.allowOnce"), note: t("permCard.once.hint"), checked: !always, onSelect: () => pickAlways(requestId, false) },
    { key: "always", label: t("approval.action.alwaysAllow"), note: t("permCard.always.hint"), checked: always, onSelect: () => pickAlways(requestId, true) },
  ] : [];
  return { offer, always, ways };
}

export function PermissionCardPanel({ pending, name, pager, actions }: { pending: Pending; name: string; pager?: ReactNode; actions?: ReactNode }) {
  const card = pending.message.card!;
  const [open, setOpen] = useState(false);
  const { always } = useRuleOffer(card, pending.requestId);
  const bar = barFor(card, name, false), kind = cardKind(card);
  const command = kind === "command" || kind === "remote-command" ? (card.exactCommand?.command ?? card.subtitle).trim() : "";
  const ownRule = card.stoppedBy === "your-rule" ? card.askFirstRule : undefined;
  const why = ownRule ? undefined : tFromServer(card.heldCode, card.held);
  const detailsId = `permission-details-${pending.requestId}`;
  const title = allowTitle(card, name);
  return (
    <div role="region" aria-label={title} data-ask-card="approval" data-permission-card={card.stoppedBy ?? ""}>
      <CardTitlebar icon={bar.icon} label={bar.label} trailing={card.waitsUntil ? <WaitsUntil at={card.waitsUntil} /> : undefined} />
      <div key={pending.requestId} data-approval-body="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3" aria-live="polite">
        <p dir="auto" className="break-words text-[15px] font-semibold leading-[22px] text-ink">{title}</p>
        {(!command || ownRule) && (
          <p dir="auto" className="break-words text-[14px] leading-5 text-ink-secondary">
            {command ? null : ownRule && !/[.!?…。]$/u.test(bar.what) ? `${bar.what}.` : bar.what}{ownRule && <PausedByRule rule={ownRule} />}
          </p>
        )}
        {command && <AskDetail text={command} mono label={t("approval.aria.reviewDetails")} />}
        {why && <WhyStopped why={why} className="mt-2.5" />}
        {bar.detail && !command && (
          <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen((value) => !value)}
            className="-ms-1.5 mt-2 inline-flex min-h-6 items-center gap-1 rounded-full px-1.5 text-[13px] leading-[18px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-9">
            {t("approval.applied.details")}
            <ChevronDown size={14} aria-hidden="true" className={cn(open && "rotate-180")} />
          </button>
        )}
        {bar.detail && !command && <div id={detailsId} hidden={!open} className="break-words text-[14px] leading-5 text-ink-secondary">{bar.detail}</div>}
        {always && <RuleToBeSaved rule={card.ruleOffer!} className="mt-2.5" />}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 px-4 pb-4">{pager}{actions}</div>
    </div>
  );
}

const ARROW = "w-[26px] rounded-s-none active:[scale:none]! px-0 shadow-[inset_0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] rtl:shadow-[inset_-0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] pointer-coarse:w-11";

export const BESIDE_ARROW = "rounded-e-none pe-2 active:[scale:none]!";

export function WaysToAllow({ rows, buttonClassName = cardPrimary(CARD_BUTTON_MD) }: { rows: readonly MenuRow[]; buttonClassName?: string }) {
  return (
    <Menu label={t("approval.allowAll.more")} rows={rows} side="top" wide>
      <MenuTrigger aria-label={t("approval.allowAll.more")} className={cn(buttonClassName, ARROW)}><ChevronDown size={12} aria-hidden="true" /></MenuTrigger>
    </Menu>
  );
}

export function PermissionCardActions({ pending, threadId, bot, tag, allowAll, arrowSpace }: {
  pending: Pending;
  threadId: string;
  bot?: Bot;
  tag?: string;
  allowAll?: AllowAll;
  arrowSpace?: "inside" | "beside";
}) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const card = pending.message.card!;
  const { offer, always, ways: byRule } = useRuleOffer(card, pending.requestId);
  const ownRule = card.stoppedBy === "your-rule";
  const decide = (behavior: "allow" | "deny", how: { saveRule?: true; always?: true } = {}) => {
    pickAlways(pending.requestId, false);
    dispatch({
      type: "decideRequest", threadId, requestId: pending.requestId, behavior,
      message: behavior === "deny" ? "Denied by the user." : undefined,
      ...how,
      onError: (_, showBanner) => answerFailed({ botId: bot?.id, threadId, messageId: pending.message.id }, showBanner),
    });
  };
  const marked = (action: string) => (tag ? { [`data-${tag}-action`]: action } : {});
  const ways: MenuRow[] = [
    ...byRule,
    ...(pending.allowTask && !card.stoppedBy ? [{ key: "task", label: t("approval.action.allowTask"), note: t("approval.action.allowTaskHint"), onSelect: () => decide("allow", { always: true }) }] : []),
    ...(pending.allowSession && !card.stoppedBy ? [{ key: "session", label: t("approval.action.alwaysAllowSession"), note: t("approval.action.alwaysAllowSessionHint"), onSelect: () => decide("allow", { always: true }) }] : []),
    ...(allowAll && !ownRule ? [{ key: "allow-all", label: t("approval.allowAll.action"), note: allowAllNames(allowAll.covers), onSelect: () => allowAll.run(allowAll.covers) }] : []),
  ];
  const menu = ways.length > 0;
  const allow = cardPrimary(CARD_BUTTON_MD);
  return (
    <span key={pending.requestId} className="flex flex-wrap items-center justify-end gap-2">
      <button {...marked("deny")} data-approval-deny="" type="button" onClick={() => decide("deny")} className={cardTertiary(CARD_BUTTON_MD)}>
        {ownRule ? t("notice.notNow") : t("approval.action.deny")}
      </button>
      <span className={cn("inline-flex shrink-0", !menu && arrowSpace === "beside" && "ps-5 pointer-coarse:ps-[38px]")}>
        <button {...marked("allow")} data-approval-allow="" type="button" onClick={() => decide("allow", always ? { saveRule: true } : {})}
          className={cn(allow, menu ? BESIDE_ARROW : arrowSpace === "inside" && "pe-[34px] pointer-coarse:pe-[52px]")}>
          {offer && !always ? t("approval.action.allowOnce") : t("permCard.allow")}
        </button>
        {menu && <WaysToAllow rows={ways} />}
      </span>
    </span>
  );
}
