const LOOKS_AGAIN_AFTER_MS = 25, LONGEST_START_MS = 20_000, ROOM_TO_SAY_WHY_MS = 1_500, AFTER_WHAT_WAITS_INSIDE_MS = 500;
let endsAt = 0;

export function startTimeLeft(longest = LONGEST_START_MS): void {
  endsAt = performance.now() + longest - ROOM_TO_SAY_WHY_MS;
}

export async function endsInTime(story: Promise<void>): Promise<void> {
  await withinTimeLeft("the end of the test", story, AFTER_WHAT_WAITS_INSIDE_MS);
}

export async function withinTimeLeft<Result>(waitingFor: string, happens: Promise<Result>, longer = 0): Promise<Result> {
  const left = endsAt - performance.now() + longer;
  let timer: NodeJS.Timeout | undefined;
  const gaveUp = new Promise<never>((_, refuse) => { timer = setTimeout(() => refuse(new Error(`never happened: ${waitingFor}`)), left); });
  try {
    return await Promise.race([happens, gaveUp]);
  } finally {
    clearTimeout(timer);
  }
}

export async function comesTrue<Seen>(what: string, look: () => Seen | undefined | false | Promise<Seen | undefined | false>): Promise<Seen> {
  for (;;) {
    const seen = await look();
    if (seen) return seen;
    await withinTimeLeft(what, new Promise((resolve) => { setTimeout(resolve, LOOKS_AGAIN_AFTER_MS); }));
  }
}
