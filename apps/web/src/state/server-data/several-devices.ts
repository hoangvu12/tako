import { isAsking, unheardDevices } from "@/lib/device-parts";
import type { MissingDevices } from "../../../../../packages/shared/device-link";

const parts = <Answer>(answer: Answer) => answer as Answer & MissingDevices;

export const isWithoutSomeDevice = <Answer>(answer: Answer) => unheardDevices(parts(answer)).length > 0;

export const isStillAsking = <Answer>(answer: Answer) => isAsking(parts(answer));

export const withNobodyLeftToAsk = <Answer>(answer: Answer): Answer => ({ ...answer, notAskedYet: undefined, missingDevices: unheardDevices(parts(answer)) });
