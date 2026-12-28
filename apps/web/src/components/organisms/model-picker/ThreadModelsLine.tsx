import { useRef, useState } from "react";

import { threadsOnOwnModel } from "../../../../../../packages/shared/thread-model";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";

export function ThreadModelsLine({ bot, className }: { bot: Bot; className?: string }) {
  const { dispatch } = useStore();
  const [busy, setBusy] = useState(0);
  const latestRequest = useRef(0);
  const count = threadsOnOwnModel(bot.modelSelection, bot.tasks ?? []).length;
  if (count === 0) return null;
  return (
    <div data-thread-models className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-secondary", className)}>
      <span>{count === 1 ? t("model.threadsOwnModelOne") : t("model.threadsOwnModel", { count })}</span>
      <TextButton size="small"
        data-switch-them-too
        onClick={() => {
          const request = ++latestRequest.current;
          dispatch({
            type: "followBotModel",
            botId: bot.id,
            onSettled: (result) => {
              if (request === latestRequest.current) setBusy(result.busy);
            },
          });
        }}
      >
        {count === 1 ? t("model.switchItToo") : t("model.switchThemToo")}
      </TextButton>
      {busy > 0 && (
        <span data-busy-threads role="status" className="basis-full">
          {busy === 1 ? t("model.busyThreadKeptModelOne") : t("model.busyThreadsKeptModel", { count: busy })}
        </span>
      )}
    </div>
  );
}
