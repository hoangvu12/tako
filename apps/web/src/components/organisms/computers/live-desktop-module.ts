import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";

export const LiveDesktop = lazyScreen("LiveDesktop", async () => (await import("./LiveDesktop")).LiveDesktop);
