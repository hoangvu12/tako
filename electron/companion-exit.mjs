/** the phone companion's exit code when another program holds one of its ports (sysexits EX_TEMPFAIL) */
export const COMPANION_PORT_TAKEN_EXIT = 75;

/** Why the companion could not start, in the person's words: a taken port is the computer's state, told to them. */
export function companionStartError({ code, expected = false, port }) {
  if (!expected && code === COMPANION_PORT_TAKEN_EXIT) return `Another app is using port ${port}, which the phone companion needs. Quit that app and turn the companion on again.`;
  return "The companion could not start: check the log";
}
