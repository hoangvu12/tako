import type { Bot, InstanceInfo } from "@/state/store";
import { connectorServiceAccess } from "@/lib/connector-grants";

export function botsUsingService(bots: Bot[], instances: InstanceInfo[], app: string): Bot[] {
  return bots.filter((bot) =>
    !bot.hidden &&
    bot.composio !== false &&
    instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)
      ?.capabilities?.composioMcp === true &&
    connectorServiceAccess(bot.connectorTools, app).level !== "none");
}
