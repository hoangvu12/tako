import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";

export const PairingQr = lazyScreen("PairingQr", async () => (await import("qrcode.react")).QRCodeSVG);
