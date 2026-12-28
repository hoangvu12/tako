import { endCall, startCall } from "../call";
import { setCurrentLink, waitsForNextCall, type CallLink, type CallTarget, type CallView } from "./link";

export interface StandInLink extends CallLink {
  show(moment: Partial<CallView>): void;
  sounds(levels: { person: number; bot: number }): void;
}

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
    change: (picked) => { if (waitsForNextCall(view, picked)) link.show({ pickWaits: true }); },
    retry: () => link.show({ phase: "connecting", trouble: undefined }),
    pause: () => link.show({ phase: "paused" }),
    resume: () => link.show({ phase: "quiet" }),
    hangUp: () => {
      endCall(target.botId);
      setCurrentLink(null);
    },
    show: (moment) => {
      view = { ...view, ...moment };
      for (const listener of changed) listener();
      setCurrentLink(link);
    },
    sounds: (next) => { levels = next; },
  };
  startCall(target.botId);
  setCurrentLink(link);
  return link;
}
