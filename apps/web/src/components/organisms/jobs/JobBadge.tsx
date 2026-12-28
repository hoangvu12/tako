import type { KnownJob } from "../../../../../../packages/shared/known-jobs";
import { t } from "@/lib/i18n";
import { Badge } from "@/components/atoms/Badge";
import { readinessOf } from "./job-words";

export function JobBadge({ job }: { job: KnownJob }) {
  if (job.stoppedLastTime) return <Badge tone="warning">{t("botPanel.jobs.stopped")}</Badge>;
  const readiness = readinessOf(job);
  switch (readiness.state) {
    case "ready": return <Badge tone="success">{t("botPanel.jobs.ready")}</Badge>;
    case "on-some": return <Badge tone="success">{t("botPanel.jobs.readyOnSome", { ready: readiness.ready.length, count: readiness.ready.length + readiness.others.length })}</Badge>;
    case "done-once": return <Badge>{t("botPanel.jobs.doneOnce")}</Badge>;
  }
}
