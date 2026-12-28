import { untilStopped } from "./until-stopped.ts";

export function createPlaces(most: number): { take(stop: AbortSignal): Promise<() => void> } {
  const waiting: Array<() => void> = [];
  let taken = 0;
  const leave = () => {
    const next = waiting.shift();
    if (next) next();
    else taken -= 1;
  };
  return {
    async take(stop) {
      if (taken < most) {
        taken += 1;
        return leave;
      }
      let arrive = () => {};
      const free = new Promise<void>((resolve) => { arrive = resolve; });
      waiting.push(arrive);
      try {
        await untilStopped(free, stop);
      } catch (error) {
        const at = waiting.indexOf(arrive);
        if (at < 0) leave();
        else waiting.splice(at, 1);
        throw error;
      }
      return leave;
    },
  };
}
