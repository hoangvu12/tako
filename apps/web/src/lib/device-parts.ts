import { activeLocale } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { READ_PARAM, type MissingDevices, type ReadHow, type UnheardDevice } from "../../../../packages/shared/device-link";

export const readPath = (path: string, how: ReadHow) => `${path}${path.includes("?") ? "&" : "?"}${READ_PARAM}=${how}`;

export const isAsking = (answer: MissingDevices | null | undefined) => Boolean(answer?.notAskedYet?.length);

export const unheardDevices = ({ missingDevices = [], notAskedYet = [] }: MissingDevices): UnheardDevice[] => [...missingDevices, ...notAskedYet];

const MINUTE_MS = 60_000;

export const partAge = (partFrom: number, now: number) => localizedRelativeTime(Math.min(partFrom, now - MINUTE_MS), activeLocale(), now);
