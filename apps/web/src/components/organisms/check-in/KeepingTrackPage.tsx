import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { EmptyState } from "@/mobile/Illustration";
import { useToDoList, useToDoRemovals } from "@/state/server-data/to-do";
import type { Bot } from "@/state/store";
import { TO_DO_GROUPS, toDoGroup, type ToDoItem } from "../../../../../../packages/shared/to-do";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { Heading } from "@/components/molecules/Heading";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";
import { SidePageHead } from "@/components/molecules/PageHead";
import { HintOrError, ItemRow } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { RemoveButton } from "./RemoveButton";
import { toDoWhen } from "./to-do-words";

function Thing({ item, notRemoved, onRemove }: { item: ToDoItem; notRemoved: boolean; onRemove: () => void }) {
  const when = toDoWhen(item);
  const line = notRemoved ? <HintOrError hint={item.line} error={t("toDo.removeFailed")} /> : item.line;
  const underTheName = (line || when) && <>{line}{when && <span className="hidden @max-[420px]:block">{when}</span>}</>;
  return (
    <ItemRow title={item.name} hint={underTheName}>
      {when && <span className="tabular-nums @max-[420px]:hidden">{when}</span>}
      <RemoveButton label={t("toDo.remove", { name: item.name })} onClick={onRemove} className="-me-[5px] ms-1" />
    </ItemRow>
  );
}

export function KeepingTrackPage({ bot }: { bot: Bot }) {
  const { value, failed, whyFailed, askAgain } = useToDoList();
  const { notRemoved, remove } = useToDoRemovals();
  const items = value?.items ?? [];
  const groups = TO_DO_GROUPS.map((group) => ({ group, things: items.filter((item) => toDoGroup(item) === group) })).filter(({ things }) => things.length > 0);
  if (phoneApp() && value && !failed && items.length === 0) return <EmptyState tako={{ look: "glasses" }} className="pt-16" title={t("toDo.empty.title")} body={t("toDo.empty.body", { name: bot.name })} />;
  return (
    <div data-keeping-track={items.length} className="@container">
      <SidePageHead title={t("checkIn.reads.promises")} about={t("toDo.about", { name: bot.name })} error={null} />
      {items.length === 0 && (value && !failed
        ? <EmptyNote>{t("toDo.none")}</EmptyNote>
        : <Rows look="page" className="mt-4"><UntilLoaded of={{ failed, askAgain }} failure={whyFailed && friendlyError(whyFailed, t("toDo.unread"))} lines={2} /></Rows>)}
      {groups.map(({ group, things }, at) => (
        <section key={group} aria-labelledby={`keeping-track-${group}`}>
          <Heading id={`keeping-track-${group}`} end={at === 0 && <NotRefreshed of={{ value, failed, askAgain }} />}>{t(`toDo.group.${group}`)}</Heading>
          <Rows look="page">
            {things.map((item) => <Thing key={item.id} item={item} notRemoved={notRemoved(item.id)} onRemove={() => remove(item.id)} />)}
          </Rows>
        </section>
      ))}
    </div>
  );
}
