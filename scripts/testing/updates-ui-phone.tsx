import { mountMobile } from "../../apps/web/src/mobile/boot";
import { webPlatform } from "../../apps/web/src/mobile/platform";
import { installUpdateFakes } from "./updates-ui-fakes";

const params = new URLSearchParams(location.search);
installUpdateFakes(params);
const last = params.get("last");
if (last) localStorage.setItem("tako-whats-new:phone", last);
mountMobile({ ...webPlatform(), kind: (params.get("os") ?? "android") as "android", appVersion: params.get("v") ?? "1.2.9" });
