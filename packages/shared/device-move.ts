export const STOPS_WORKING = ["messenger", "webhook", "room", "roomRoutine", "job", "wait", "otherWait", "limitTurn", "laterRun", "toolServer", "macControl"] as const;
export const SET_UP_AGAIN = ["model", "botApi", "browser", "browserSteps", "phone", "folder", "signInFile", "link", "computer", "command", "customAccess", "instructions", "skill", "task", "savedData", "ownSettings"] as const;
export const NOT_CHECKED = ["unreadList"] as const;
export type StaysBehindKind = (typeof STOPS_WORKING | typeof SET_UP_AGAIN | typeof NOT_CHECKED)[number];

/** `names`: what each is called, or empty for a kind a bot has only one of. */
export interface StaysBehind { kind: StaysBehindKind; names: string[] }

/** `GET /api/device-moves/:botId/plan?deviceId=`, and the 409 of a move that nobody confirmed. `confirm` stands for
 * exactly this list: `POST /api/device-moves/:botId` with it starts the move only while the list is still the same. */
export interface DeviceMovePlan { staysBehind: StaysBehind[]; confirm: string }

/** `GET /api/home/plan?home=`, and the 409 of a Home change that nobody confirmed: what stays behind when that device
 * becomes Home. `moves`: the main bot that moves there, or null when the main bot already there takes over from the
 * others. `confirm`: there only while something on the list still needs a yes; `PUT /api/home` with it says yes to
 * exactly this list. For the device that is Home already, that is what came up after Home changed. */
export interface HomePlan { staysBehind: StaysBehind[]; moves: string | null; confirm?: string }
