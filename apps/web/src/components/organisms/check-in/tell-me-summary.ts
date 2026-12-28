import { clock } from "@/lib/automations";
import { t } from "@/lib/i18n";
import type { ProactivePrefs } from "../../../../../../packages/shared/check-in";

const shown = (time: string) => clock(new Date(`2000-01-01T${time}`).getTime(), true);

export function tellMeSummary({ tell, never, quiet }: ProactivePrefs): string {
  const count = tell.length + never.length;
  const hours = quiet && { from: shown(quiet.from), to: shown(quiet.to) };
  if (hours) return count ? t("checkIn.tell.linesAndQuiet", { count, ...hours }) : t("checkIn.tell.quiet", hours);
  return count ? t("checkIn.tell.lines", { count }) : t("checkIn.tell.none");
}
