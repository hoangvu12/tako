import type { WireDevice } from "../../../packages/shared/device-link.ts";

export const AT_ONCE_HEADER = "x-tako-at-once";
export const READ_MS = 2_000;
const GRACE_MS = 250;
const KEPT_ANSWERS = 200;

const listOf = (deviceId: string, path: string) => `${deviceId} ${path.split("?", 1)[0]}`;

export type Soon<T> = { answer: T | undefined; from: "device" | "last-known"; missing: boolean };

export async function within<T>(work: Promise<T>, waitMs: number): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => { timer = setTimeout(() => resolve("late"), waitMs); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function createDeviceReads(deps: {
  ask<T>(deviceId: string, path: string, timeoutMs: number): Promise<T>;
  changedSinceServed(deviceId: string): void;
}) {
  const silent = new Set<string>();
  const changedAt = new Map<string, number>();
  const readAt = new Map<string, number>();
  const answers = new Map<string, unknown>();
  const running = new Map<string, { startedAt: number; work: Promise<unknown> }>();
  let clock = 0;

  function keepAnswer(key: string, answer: unknown): void {
    answers.delete(key);
    answers.set(key, answer);
    if (answers.size > KEPT_ANSWERS) answers.delete(answers.keys().next().value!);
  }

  function heard(deviceId: string): void {
    if (silent.delete(deviceId)) deps.changedSinceServed(deviceId);
  }

  function ask<T>(deviceId: string, path: string, learn: (answer: T) => void): Promise<T | undefined> {
    const key = `${deviceId} ${path}`;
    const list = listOf(deviceId, path);
    const same = running.get(key);
    if (same && same.startedAt > (changedAt.get(deviceId) ?? 0)) return same.work as Promise<T | undefined>;
    const startedAt = ++clock;
    const work = deps.ask<T>(deviceId, path, READ_MS).then((answer) => {
      readAt.set(list, startedAt);
      learn(answer);
      heard(deviceId);
      return answer;
    }, () => {
      if (!silent.has(deviceId)) {
        silent.add(deviceId);
        deps.changedSinceServed(deviceId);
      }
      return undefined;
    }).finally(() => { if (running.get(key)?.startedAt === startedAt) running.delete(key); });
    running.set(key, { startedAt, work });
    return work;
  }

  return {
    askSilentAgain(deviceId: string): void { if (silent.has(deviceId)) void ask(deviceId, "/api/waits", () => {}); },
    changedThere(deviceId: string): void { changedAt.set(deviceId, ++clock); },
    forget(deviceId: string): void {
      silent.delete(deviceId);
      changedAt.delete(deviceId);
      for (const kept of [readAt, answers]) for (const key of kept.keys()) if (key.startsWith(`${deviceId} `)) kept.delete(key);
    },
    async soon<T>(device: WireDevice, path: string, options: { atOnce: boolean; learn?: (answer: T) => void; lastKnown?: () => T }): Promise<Soon<T>> {
      const key = `${device.id} ${path}`;
      const lastKnown = options.lastKnown ?? (() => answers.get(key) as T | undefined);
      if (!device.online) return { answer: options.lastKnown?.(), from: "last-known", missing: true };
      const unread = (changedAt.get(device.id) ?? 0) > (readAt.get(listOf(device.id, path)) ?? 0);
      const wasSilent = silent.has(device.id);
      const served = lastKnown();
      const work = ask<T>(device.id, path, options.learn ?? ((answer) => keepAnswer(key, answer)));
      const waitMs = wasSilent ? 0 : options.atOnce ? (unread ? GRACE_MS : 0) : unread ? READ_MS : GRACE_MS;
      const answer = await within(work, waitMs);
      if (answer !== "late") return answer === undefined ? { answer: lastKnown(), from: "last-known", missing: true } : { answer, from: "device", missing: false };
      void work.then((late) => { if (late !== undefined && JSON.stringify(served) !== JSON.stringify(lastKnown())) deps.changedSinceServed(device.id); });
      return { answer: served, from: "last-known", missing: wasSilent || served === undefined };
    },
    now: <T>(device: WireDevice, path: string, learn: (answer: T) => void): Promise<T | undefined> => (device.online ? ask(device.id, path, learn) : Promise.resolve(undefined)),
  };
}

export type DeviceReads = ReturnType<typeof createDeviceReads>;
