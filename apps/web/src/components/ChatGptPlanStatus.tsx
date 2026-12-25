import { ExternalLink } from "../icons";
import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";

const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

export function ChatGptPlanStatus() {
  return (
    <div data-chatgpt-plan-status className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-secondary">
      <span>{t("engineSetup.chatgpt.using")}</span>
      <a href={CHATGPT_USAGE_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline" onClick={(event) => {
        if (window.takoDesktop?.openExternal) { event.preventDefault(); void openExternalLink(CHATGPT_USAGE_URL); }
      }}>{t("engineSetup.chatgpt.manageUsage")}<ExternalLink size={11} /></a>
    </div>
  );
}
