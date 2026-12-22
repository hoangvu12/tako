/** What stops working when a bot moves to another Device, and what its person sets up again there. A list shows them in
 * this order. */
export const STOPS_WORKING = ["messenger", "webhook", "room", "roomRoutine", "job", "wait", "otherWait", "toolServer", "macControl"] as const;
export const SET_UP_AGAIN = ["model", "botApi", "browser", "phone", "folder", "computer", "command", "customAccess"] as const;
export type StaysBehindKind = (typeof STOPS_WORKING | typeof SET_UP_AGAIN)[number];

/** `names`: what each is called, or empty for a kind a bot has only one of. */
export interface StaysBehind { kind: StaysBehindKind; names: string[] }

/** `GET /api/device-moves/:botId/plan?deviceId=`, and the 409 of a move that nobody confirmed. `confirm` stands for
 * exactly this list: `POST /api/device-moves/:botId` with it starts the move only while the list is still the same. */
export interface DeviceMovePlan { staysBehind: StaysBehind[]; confirm: string }
