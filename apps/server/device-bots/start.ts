import type { DeviceLink } from "../device-link/link.ts";
import type { RequestAuth } from "../request-auth.ts";
import { indexHome } from "../home-index/device.ts";
import type { Store } from "../store.ts";
import type { MovedOutEntries } from "../device-move/moved-out.ts";
import type { AutomationsHere } from "./automations.ts";
import { createDeviceBotRoutes, type HostedHere } from "./routes.ts";
import { serveOwnApp } from "./serve.ts";

export function startDeviceBots(deps: { link: DeviceLink; port: number; ownerToken: () => string | undefined; personToken: string; person(auth: RequestAuth): boolean;
  broadcast: (payload: Record<string, unknown>, options?: { adminOnly?: boolean }) => void; here: (botId: string) => boolean; store: Pick<Store, "bots" | "botByThread" | "reorderBots" | "onChange">; chosenHome(): string | null;
  hostedHere: HostedHere; localBot(id: string): object | null; movedOut: Pick<MovedOutEntries, "get" | "all">; automations: AutomationsHere; movingRefusal(ids: readonly string[]): string | null; sawBusy(botId: string): void; ownVoicesChangedOn(deviceId: string): void }): ReturnType<typeof createDeviceBotRoutes> {
  const own = { port: deps.port, ownerToken: deps.ownerToken, personToken: deps.personToken };
  serveOwnApp(deps.link, own, deps.automations.queues);
  return createDeviceBotRoutes({ link: deps.link, broadcast: deps.broadcast, here: deps.here, store: deps.store, own,
    home: () => indexHome(deps.link, deps.chosenHome()), chosenHome: deps.chosenHome, hostedHere: deps.hostedHere, localBot: deps.localBot, movedOut: deps.movedOut, automations: deps.automations, movingRefusal: deps.movingRefusal, sawBusy: deps.sawBusy, ownVoicesChangedOn: deps.ownVoicesChangedOn, person: deps.person });
}
