import { cn } from "@/lib/cn";
import { canWatchScreens, showsItsScreen, useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import { frontTab, NEW_PAGE, sideShown } from "@/state/right-side";
import { useStore } from "@/state/store";
import { Monitor } from "../icons";
import { SIMPLE_CORNER_BUTTON, SIMPLE_TOP_BUTTON } from "./SidebarSimpleTop";

const ASK_EVERY_MS = 30_000;

export const SidebarScreensButton = ({ corner = false }: { corner?: boolean }) => canWatchScreens() && <ScreensButton corner={corner} />;

function ScreensButton({ corner }: { corner: boolean }) {
  const { state, dispatch } = useStore();
  const devices = useDevices(ASK_EVERY_MS)?.devices;
  const side = state.rightSide;
  if (!side || !devices?.some(showsItsScreen) || !state.bots.some((bot) => bot.id === state.selectedId)) return null;
  const inFront = sideShown(side, state.selectedId) && frontTab(side, state.selectedId)?.kind === "screen";
  return (
    <button type="button" data-sidebar-screens aria-pressed={inFront} aria-label={t("sidebar.screens")} title={t("sidebar.screens")}
      onClick={() => dispatch({ type: "frontTab", id: NEW_PAGE })}
      className={cn(corner ? SIMPLE_CORNER_BUTTON : SIMPLE_TOP_BUTTON, inFront && "border-transparent bg-ink/[0.1] bg-none text-ink hover:bg-ink/[0.1] hover:bg-none hover:text-ink")}>
      <Monitor size={corner ? 17 : 16} aria-hidden="true" />
    </button>
  );
}
