import type { CompanionBridge } from "@/components/organisms/phone-setup/companion-types";

export const companionBridge = (): CompanionBridge | null =>
  (globalThis as { takoDesktop?: { companion?: CompanionBridge } }).takoDesktop?.companion ?? null;
