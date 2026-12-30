const LONGEST_TEST_MS = 20_000, ROOM_TO_SAY_WHY_MS = 1_500;
let startedAt = performance.now();

export function startTimeLeft(): void {
  startedAt = performance.now();
}

export async function withinTimeLeft<Result>(waitingFor: string, happens: Promise<Result>): Promise<Result> {
  const left = startedAt + LONGEST_TEST_MS - ROOM_TO_SAY_WHY_MS - performance.now();
  let timer: NodeJS.Timeout | undefined;
  const gaveUp = new Promise<never>((_, refuse) => { timer = setTimeout(() => refuse(new Error(`never happened: ${waitingFor}`)), left); });
  try {
    return await Promise.race([happens, gaveUp]);
  } finally {
    clearTimeout(timer);
  }
}
