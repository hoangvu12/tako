import { PLACE_LABELS } from "../../packages/shared/app-places.ts";
import { SETTING_LABELS } from "../../packages/shared/app-settings-list.ts";
import { ACTION_LABEL_KEYS } from "./action-catalog/labels.ts";
import type { AppText } from "./server-lines.ts";

const SERVER_PREFIX = "server.";
const SHARED_LABELS = [...PLACE_LABELS, ...SETTING_LABELS, ...ACTION_LABEL_KEYS];
const shared: ReadonlySet<string> = new Set(SHARED_LABELS);

export type ServerLineKey = Extract<AppText, `${typeof SERVER_PREFIX}${string}` | (typeof SHARED_LABELS)[number]>;

export const isServerLineKey = (key: string): boolean => key.startsWith(SERVER_PREFIX) || shared.has(key);
