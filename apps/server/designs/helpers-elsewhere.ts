import { z } from "zod";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { openedOnItself } from "../host/thread-results.ts";
import type { Store } from "../store.ts";

const ANSWER_MS = 3_000;

const designHelpersWorking = linkRoute("design-helpers-working",
  z.object({ threadIds: z.array(z.string().min(1)) }),
  z.object({ working: z.array(z.string()) }));

export interface StartedHelper {
  threadId: string;
  deviceId: string;
  parent: { botId: string; threadId: string };
  startedAt: number;
  state: string;
  heardAt?: number;
}

export interface HostedHelper {
  threadId: string;
  parentDeviceId: string;
  parent: { threadId: string };
}

export interface Opener { botId: string; threadId: string; at: number }

export interface HelpersElsewhereDeps {
  link(): Pick<DeviceLink, "devices" | "call" | "handle">;
  store: Pick<Store, "botByThread" | "taskByThread">;
  families(): { started: readonly StartedHelper[]; hosted: readonly HostedHelper[] };
  owesResult(threadId: string): boolean;
}

export function createHelpersElsewhere({ link, store, families, owesResult }: HelpersElsewhereDeps) {
  const started = (threadId: string) => families().started.find((helper) => helper.threadId === threadId);
  const hosted = (threadId: string) => families().hosted.find((helper) => helper.threadId === threadId);
  const online = (deviceId: string) => link().devices().some((device) => device.id === deviceId && device.online);

  function hostedAbove(threadId: string): HostedHelper | undefined {
    for (let at: string | undefined = threadId; at;) {
      const found = hosted(at);
      if (found) return found;
      const bot = store.botByThread(at);
      const task = bot && store.taskByThread(bot.id, at);
      at = task ? openedOnItself(bot, task) : undefined;
    }
    return undefined;
  }

  async function working(helpers: readonly StartedHelper[]): Promise<Set<string>> {
    const byDevice = Map.groupBy(helpers.filter(({ deviceId }) => online(deviceId)), ({ deviceId }) => deviceId);
    const answers = await Promise.all([...byDevice].map(async ([deviceId, theirs]) => {
      const threadIds = theirs.map(({ threadId }) => threadId);
      try {
        return (await link().call(deviceId, designHelpersWorking, { threadIds }, { timeoutMs: ANSWER_MS })).working;
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        return online(deviceId) && error.status !== 404 ? threadIds : [];
      }
    }));
    return new Set(answers.flat());
  }

  async function worksHere({ threadId }: HostedHelper): Promise<boolean> {
    if (owesResult(threadId)) return true;
    return (await working(families().started.filter(({ parent }) => hostedAbove(parent.threadId)?.threadId === threadId))).size > 0;
  }

  return {
    started,
    hostedAbove,
    working,
    startedBy: (botId: string) => families().started.filter(({ parent }) => parent.botId === botId),
    openedFrom(threadId: string): Opener | undefined {
      const helper = started(threadId) ?? started(hosted(threadId)?.parent.threadId ?? "");
      return helper && { ...helper.parent, at: helper.startedAt };
    },
    reportedSince(threadId: string, since: number): boolean {
      const helper = started(threadId);
      return (helper?.state === "done" || helper?.state === "failed") && (helper.heardAt ?? 0) >= since;
    },
    serve(): void {
      link().handle(designHelpersWorking, async ({ threadIds }, caller) => {
        const asked = families().hosted.filter((helper) => helper.parentDeviceId === caller.id && threadIds.includes(helper.threadId));
        const works = await Promise.all(asked.map(worksHere));
        return { working: asked.filter((_, at) => works[at]).map(({ threadId }) => threadId) };
      });
    },
  };
}

export type HelpersElsewhere = ReturnType<typeof createHelpersElsewhere>;
