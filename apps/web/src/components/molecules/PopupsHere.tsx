import { useCallback, useState, type ReactNode } from "react";
import { PlaceInWindow } from "./popup";

function newPopupsElement() {
  const element = document.createElement("div");
  element.className = "contents";
  return element;
}

export function PopupsHere({ children, skin }: { children: ReactNode; skin?: string }) {
  const [popups] = useState(newPopupsElement);
  const place = useCallback((end: HTMLDivElement | null) => { end?.append(popups); }, [popups]);
  return (
    <PlaceInWindow value={popups}>
      {children}
      <div ref={place} data-skin={skin} data-no-swipe="" className="contents" />
    </PlaceInWindow>
  );
}
