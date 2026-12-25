import { lazyScreen } from "./lazy-screen";

export { lazyScreen, type LazyScreen } from "./lazy-screen";
export { BotSettingsDialog } from "./BotSettingsDialog";

export const VoiceSetupDialog = lazyScreen("VoiceSetupDialog", async () => (await import("./VoiceSetupDialog")).VoiceSetupDialog);
export const EngineSetupCard = lazyScreen("EngineSetup", async () => (await import("./EngineSetup")).EngineSetup);

// Rarely opened, so never fetched ahead. The team library is what brings the YAML parser in.
export const PhoneAppDialog = lazyScreen("PhoneAppDialog", async () => (await import("./PhoneAppDialog")).PhoneAppDialog);
export const TeamLibraryPanel = lazyScreen("TeamLibraryPanel", async () => (await import("./TeamLibraryPanel")).TeamLibraryPanel);
export const TraceDialog = lazyScreen("TraceDialog", async () => (await import("./usage/TraceView")).TraceDialog);
export const PlaceSetupSheet = lazyScreen("PlaceSetup", async () => (await import("./PlaceSetup")).PlaceSetup);
