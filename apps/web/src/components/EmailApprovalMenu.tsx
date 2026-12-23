import { reviewsEmail } from "../../../../packages/shared/outbound";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { Check, ChevronDown } from "../icons";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";

export function EmailApprovalMenu({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const reviews = reviewsEmail(bot);
  const choice = (emailReview: boolean, label: string, note: string) => ({
    key: emailReview ? "review" : "send", label, note, checked: reviews === emailReview,
    trailing: reviews === emailReview ? <Check size={16} aria-hidden="true" className="shrink-0" /> : undefined,
    onSelect: () => dispatch({ type: "updateBot", botId: bot.id, patch: { emailReview } }),
  });
  return (
    <SidebarPopoverMenu
      ariaLabel={t("permissions.emailReview.title")}
      triggerLabel={t("emailReview.needsApproval")}
      align="end"
      triggerClassName="flex min-h-6 items-center gap-1 rounded-full px-2 text-[13px] leading-[18px] text-ink-tertiary hover:bg-ink/[0.07] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-9"
      renderTrigger={() => <>{t("emailReview.needsApproval")}<ChevronDown size={14} aria-hidden="true" /></>}
      items={[
        choice(true, t("permissions.emailReview.title"), t("permissions.emailReview.on")),
        choice(false, t("emailReview.skip", { name: bot.name }), t("emailReview.skipNote")),
      ]}
    />
  );
}
