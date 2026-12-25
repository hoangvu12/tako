export const KEY_IS_AWAY = "Home is offline and has the API key for this. Try again when it's back.";

let away: ReadonlySet<string> = new Set();
export const setKeysAway = (ids: Iterable<string>): void => { away = new Set(ids); };
/** One of these keys is saved, and this device has to get it from Home first. */
export const keyIsAway = (...ids: string[]): boolean => ids.some((id) => away.has(id));
