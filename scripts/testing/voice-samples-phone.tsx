import { openStandInCall } from "../../apps/web/src/lib/call/stand-in";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { mountMobile } from "../../apps/web/src/mobile/boot";
import { webPlatform } from "../../apps/web/src/mobile/platform";

setEmailGateDone("skipped");
Object.assign(window, { openStandInCall });
mountMobile({ ...webPlatform(), kind: "android" });
