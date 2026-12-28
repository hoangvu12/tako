import { useEffect } from "react";

import { panelTabs } from "@/lib/store-app";
import { Card } from "@/components/molecules/rows";
import { PanelAdvancedTab, PanelComputerTab, PanelDetailsTab } from "./PanelShell";
import { SIDE_PANEL_CLS } from "@/components/organisms/right-side/side-panel";

const bar = "block rounded-md bg-ink/[0.06] motion-safe:animate-pulse";

/** The docked bot panel while the window loads: its frame and the shapes of what it will hold, never a guess at which
 * bot it will show. */
export function PanelPlaceholder() {
  useEffect(() => {
    void PanelDetailsTab.preload().catch(() => {});
    void PanelAdvancedTab.preload().catch(() => {});
    void PanelComputerTab.preload().catch(() => {});
  }, []);
  return (
    <aside data-panel-placeholder aria-busy="true" className={SIDE_PANEL_CLS}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col overflow-hidden px-4">
          <div className="flex flex-col items-center pb-3 pt-2">
            <span className={`${bar} size-16 rounded-full`} />
            <div className="mt-4 flex h-[26px] items-center"><span className={`${bar} h-4 w-24`} /></div>
          </div>
          <div className="flex justify-center gap-2 pb-2.5 pt-1">
            {panelTabs().map((id) => <span key={id} className={`${bar} my-1 h-[18px] w-14 rounded-full`} />)}
          </div>
          <div className="flex flex-col gap-3 pt-2.5">
            {[3, 2, 4].map((rows, card) => (
              <Card key={card}>
                <div className="flex flex-col gap-3 px-3 py-3">
                  {Array.from({ length: rows }, (_, row) => <span key={row} className={`${bar} h-3.5`} style={{ width: `${72 - ((row + card) % 3) * 14}%` }} />)}
                </div>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
