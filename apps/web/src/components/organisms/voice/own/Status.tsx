import type { ReactNode } from "react";

import { Warning } from "../choose/ModelRow";

export function Status({ children, warns = false }: { children?: ReactNode; warns?: boolean }) {
  return (
    <div data-voice-own-status="" aria-live="polite" className="flex min-h-9 items-start justify-center text-center text-label text-ink-secondary drawer:min-h-10 drawer:text-body">
      {warns ? <span className="text-start"><Warning>{children}</Warning></span> : <span className="flex items-center gap-1.5">{children}</span>}
    </div>
  );
}
