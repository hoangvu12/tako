import { createContext, use, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const RoomUnder = createContext<HTMLElement | null>(null);

export function WithRoomUnder({ children }: { children: ReactNode }) {
  const [room, setRoom] = useState<HTMLElement | null>(null);
  return (
    <RoomUnder value={room}>
      {children}
      <div ref={setRoom} className="mt-1 flex flex-col gap-1 empty:hidden" />
    </RoomUnder>
  );
}

export function UnderSentence({ children }: { children: ReactNode }) {
  const room = use(RoomUnder);
  return room ? createPortal(children, room) : children;
}
