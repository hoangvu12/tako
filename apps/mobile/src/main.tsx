import { hideSplash } from "./splash";
import { mountMobile } from "@/mobile/boot";
import { webPlatform } from "@/mobile/platform";
import { nativePlatform, onPhone } from "./native-platform";

const platform = onPhone() ? await nativePlatform() : webPlatform();
mountMobile(platform, hideSplash);
