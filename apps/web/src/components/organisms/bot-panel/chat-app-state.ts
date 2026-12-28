import { t } from "@/lib/i18n";
import type { MessengerStatus } from "../../../../../../packages/shared/messengers";

export function stateLine(app: MessengerStatus): string {
  if (app.state === "not_connected") return t("chatApps.notConnected");
  if (app.state === "error") return t("chatApps.notWorking");
  if (!app.owner) return t("chatApps.notFinished");
  return app.waiting.length > 0 ? t("chatApps.groupsWaiting", { count: app.waiting.length }) : app.handle ?? "";
}
