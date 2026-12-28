import { useContext } from "react";
import { pathInWords, type AppPlace } from "../../../../../../packages/shared/app-places";
import { t } from "@/lib/i18n";
import { openPlace } from "@/lib/open-settings";
import { phoneApp } from "@/lib/store-app";
import { StoreRefContext } from "@/state/store-ref-context";
import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";
import { useThreadRefs } from "./ThreadRefs";

export function AppPlaceChip({ place, otherBotId, threadId }: { place: AppPlace; otherBotId?: string; threadId?: string }) {
  const store = useContext(StoreRefContext);
  const { threads, currentBotId } = useThreadRefs();
  const owner = otherBotId ?? threads.find((thread) => thread.threadId === threadId)?.botId ?? currentBotId;
  const name = threads.find((thread) => thread.botId === owner)?.botName ?? t("botPanel.page.settings");
  const words = pathInWords(place, phoneApp() ? place.phonePath ?? place.path : place.path, t, name);
  if (phoneApp() || !store || (place.target.kind === "bot" && !owner)) return <span className="font-medium">{words}</span>;
  return (
    <Pressable data-place={place.id} className="mention-highlight mention-chip place-chip" onClick={() => openPlace(place, owner ?? "", store.dispatch)}>
      <Icon name={place.icon} size={16} />
      <span>{words}</span>
    </Pressable>
  );
}
