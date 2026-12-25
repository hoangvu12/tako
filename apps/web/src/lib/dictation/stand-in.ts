import { replaceTakeOpener, type TakeEvents } from "./link";

export interface StandInTake extends TakeEvents {
  lastAsked(): "nothing" | "finish" | "cancel";
}

export interface StandInDictation {
  take(): StandInTake | null;
  remove(): void;
}

export function standInDictation(): StandInDictation {
  let current: StandInTake | null = null;
  const remove = replaceTakeOpener((on) => {
    let asked: ReturnType<StandInTake["lastAsked"]> = "nothing";
    current = { ...on, lastAsked: () => asked };
    return {
      finish: () => { asked = "finish"; },
      cancel: () => { asked = "cancel"; },
    };
  });
  return { take: () => current, remove };
}
