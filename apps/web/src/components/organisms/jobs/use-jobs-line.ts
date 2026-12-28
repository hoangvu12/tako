import { t } from "@/lib/i18n";
import { useKnownJobs } from "@/state/server-data/known-jobs";
import type { Bot } from "@/state/store";
import { loadedLine } from "@/components/organisms/bot-panel/loaded-line";
import { jobCount } from "./job-words";

export function useJobsLine(bot: Pick<Bot, "id">): string | undefined {
  return loadedLine(useKnownJobs(bot.id), ({ jobs }) => (jobs.length ? jobCount(jobs.length) : t("botPanel.none")));
}
