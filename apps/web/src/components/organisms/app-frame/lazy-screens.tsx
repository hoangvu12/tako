import { lazyScreen } from "./lazy-screen";

export { lazyScreen, type LazyScreen } from "./lazy-screen";
export { BotSettingsDialog } from "@/components/organisms/bot-panel/BotSettingsDialog";

export const EngineSetupCard = lazyScreen("EngineSetup", async () => (await import("@/components/organisms/engines/EngineSetup")).EngineSetup);

export const PhoneAppDialog = lazyScreen("PhoneAppDialog", async () => (await import("@/components/organisms/phone-setup/PhoneAppDialog")).PhoneAppDialog);
export const TeamLibraryPanel = lazyScreen("TeamLibraryPanel", async () => (await import("@/components/organisms/onboarding/TeamLibraryPanel")).TeamLibraryPanel);
export const TraceDialog = lazyScreen("TraceDialog", async () => (await import("@/components/organisms/usage/TraceView")).TraceDialog);
export const PlaceSetupSheet = lazyScreen("PlaceSetup", async () => (await import("@/components/organisms/computers/PlaceSetup")).PlaceSetup);
