import { t } from "@/lib/i18n";
import { jobsForReview, jobsOf } from "@/lib/tracked-tasks";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useTrackedTasks } from "@/state/server-data/tracked-tasks";
import { useStore } from "@/state/store";
import { ListChecks } from "@/icons";
import { OfferRow } from "@/components/organisms/right-side/offers";

export function TasksOffer() {
  return useOwnerOrAdmin() === true && <TasksRow />;
}

function TasksRow() {
  const { state, dispatch } = useStore();
  const { value } = useTrackedTasks();
  const count = jobsForReview(jobsOf(state.bots, value?.tasks ?? [])).length;
  return (
    <OfferRow kind="tasks" icon={<ListChecks size={16} aria-hidden="true" />} title={t("side.tab.tasks")} note={count ? t("tasks.forReview", { count }) : undefined}
      onClick={() => dispatch({ type: "openTab", tab: { kind: "tasks" } })} />
  );
}
