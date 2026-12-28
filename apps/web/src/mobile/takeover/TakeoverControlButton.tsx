import { Loader2 } from "../../icons";
import { Pressable } from "@/components/atoms/Pressable";
import type { ScreenControl } from "@/components/organisms/computers/ComputerFullscreen";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { haptic } from "../haptics";

export function TakeoverControlButton({ control, hint, compact = false }: {
  control: ScreenControl;
  hint: { count: number; shown: boolean };
  compact?: boolean;
}) {
  const action = control.held ? control.onDone : control.onTake;
  const label = controlTitle(control);
  const status = control.held ? t("computer.inControl") : t("computer.watching");

  return (
    <div
      data-computer-control={control.held ? "held" : "watching"}
      data-compact={compact ? "" : undefined}
      className="pointer-events-auto relative inline-flex items-center"
    >
      <span aria-live="polite" className="sr-only">
        {status}
        {hint.shown ? ` ${t("computer.takeControlHint")}` : ""}
      </span>
      {!control.held && (
        <span
          key={hint.count}
          aria-hidden="true"
          data-computer-hint={hint.shown ? "" : undefined}
          className={cn(
            "pointer-events-none absolute inset-0 rounded-full opacity-0 shadow-[0_0_0_3px_rgb(255_255_255/0.24),0_0_16px_3px_rgb(255_255_255/0.18)]",
            hint.shown && "computer-watch-hint",
          )}
        />
      )}
      {action ? (
        <Pressable
          onClick={() => { haptic("tap"); action(); }}
          busy={control.busy}
          data-takeover-glass="control"
          className={cn(
            "takeover-glass relative inline-flex items-center justify-center rounded-full font-medium text-white data-busy:opacity-55",
            compact ? "min-h-9 px-3 text-label" : "h-11 px-[18px] text-lead leading-5",
          )}
        >
          <span className={cn(!control.held && control.pending && "invisible")}>{label}</span>
          {!control.held && control.pending && (
            <span data-computer-taking="" aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
              <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />
            </span>
          )}
        </Pressable>
      ) : (
        <span data-takeover-glass="control" className={cn("takeover-glass inline-flex items-center rounded-full font-medium text-white/75", compact ? "min-h-9 px-3 text-label" : "h-11 px-[18px] text-lead")}>
          {status}
        </span>
      )}
    </div>
  );
}

export function controlTitle(control: ScreenControl): string {
  const action = control.held ? control.onDone : control.onTake;
  if (!action) return control.held ? t("computer.inControl") : t("computer.watching");
  return control.held ? (control.asked ? t("computer.done") : t("computer.stopControl")) : t("computer.takeControl");
}
