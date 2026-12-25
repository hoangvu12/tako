import { endCall, startCall } from "../call";
import { putOnLine, type CallLink, type CallTarget, type CallView } from "./link";

export interface StandInLink extends CallLink {
  /** Shows any moment of a call on demand. */
  show(moment: Partial<CallView>): void;
  sounds(levels: { person: number; bot: number }): void;
}

/** A call without a server, microphone or service, for building and checking what is drawn of one. */
export function openStandInCall(target: CallTarget): StandInLink {
  let view: CallView = { ...target, phase: "connecting", muted: false, turns: [] };
  let levels = { person: 0, bot: 0 };
  const changed = new Set<() => void>();
  const link: StandInLink = {
    view: () => view,
    subscribe: (listener) => {
      changed.add(listener);
      return () => changed.delete(listener);
    },
    levels: () => levels,
    mute: (muted) => link.show({ muted }),
    change: () => {},
    retry: () => link.show({ phase: "connecting", trouble: undefined }),
    hangUp: () => {
      endCall(target.botId);
      putOnLine(null);
    },
    show: (moment) => {
      view = { ...view, ...moment };
      for (const listener of changed) listener();
      putOnLine(link);
    },
    sounds: (next) => { levels = next; },
  };
  startCall(target.botId);
  putOnLine(link);
  return link;
}
