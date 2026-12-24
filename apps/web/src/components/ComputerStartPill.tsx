import { ChevronRight } from "../icons";
import { keepPress } from "@/lib/keep-press";
import type { SurfaceOpener } from "./right-side/use-surface-opener";
import { WorkingDots } from "./WorkingIndicator";

export function ComputerStartPill({ opens, children }: { opens: SurfaceOpener | undefined; children: string }) {
  return (
    <div className="flex justify-start">
      {opens ? (
        <button type="button" title={opens.label} className="ui-pill cursor-pointer" onPointerDown={keepPress} onClick={opens.open}><WorkingDots size={3.5} />{children}<ChevronRight size={13} aria-hidden="true" /></button>
      ) : <div className="ui-pill"><WorkingDots size={3.5} />{children}</div>}
    </div>
  );
}
