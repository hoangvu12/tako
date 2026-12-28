import { t } from "@/lib/i18n";
import type { Place } from "../../../../../../packages/shared/model-providers";

export const placeLine = (place: Place): string => t(place === "server" ? "models.place.server" : "models.place.computer");
