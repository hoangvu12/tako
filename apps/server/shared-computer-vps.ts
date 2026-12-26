import { vpsSshAlias, type AppConfig } from "./config.ts";
import { sharedComputerOwner, type SharedComputer } from "./shared-computer.ts";

export function sharedComputerVpsTarget(cfg: AppConfig, computer: Pick<SharedComputer, "id">) {
  const alias = vpsSshAlias(cfg);
  return { ownerId: sharedComputerOwner(computer.id), config: alias ? { vps: { sshAlias: alias } } : {} };
}
