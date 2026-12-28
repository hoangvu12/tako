import type { CompanionBridge } from "@/components/organisms/phone-setup/PhoneSetupFlow";

export const companionBridge = (): CompanionBridge | null =>
  // SAFETY: the preload owns this narrow bridge; browser builds are guarded by the optional lookup.
  (globalThis as { takoDesktop?: { companion?: CompanionBridge } }).takoDesktop?.companion ?? null;
