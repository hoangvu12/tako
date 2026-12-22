/** What a bot cannot take along when it moves to another Device, by what it is. */
export const STAYS_BEHIND_KINDS = [
  "wait", "otherWait", "webhook", "room", "roomRoutine", "job", "messenger", "botApi", "toolServer", "command",
  "model", "customAccess", "computer", "macControl", "folder", "browser", "phone",
] as const;
export type StaysBehindKind = (typeof STAYS_BEHIND_KINDS)[number];

/** `names`: what each is called, or empty for a kind a bot has only one of. */
export interface StaysBehind { kind: StaysBehindKind; names: string[] }

/** `GET /api/device-moves/:botId/plan?deviceId=`, and the 409 of a move that nobody confirmed. `confirm` stands for
 * exactly this list: `POST /api/device-moves/:botId` with it starts the move only while the list is still the same. */
export interface DeviceMovePlan { staysBehind: StaysBehind[]; confirm: string }
