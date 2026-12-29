import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";

export const PanelDetailsTab = lazyScreen("BotPanelDetails", async () => (await import("./DetailsTab")).DetailsTab);
export const PanelLibraryTab = lazyScreen("BotPanelLibrary", async () => (await import("@/components/organisms/library/LibraryTab")).LibraryTab);
export const PanelAdvancedTab = lazyScreen("BotPanelAdvanced", async () => (await import("./AdvancedTab")).AdvancedTab);
export const PanelAvatarEditor = lazyScreen("BotPanelAvatar", async () => (await import("./AvatarEditorCard")).AvatarEditorCard);
export const PanelPageBody = lazyScreen("BotPanelPages", async () => (await import("./pages")).PageBody);
export const PanelComputerTab = lazyScreen("BotPanelComputer", async () => (await import("@/components/organisms/computers/ComputerTab")).ComputerTab);
export const PanelDesignsTab = lazyScreen("BotPanelDesigns", async () => (await import("@/components/organisms/designs/DesignsTab")).DesignsTab);
