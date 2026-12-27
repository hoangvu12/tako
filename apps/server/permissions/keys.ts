const ENTER = /(?:^|\+)(?:numpad|kp_)?(?:enter|return)$/iu;
const MOVES = /^(?:shift\+)?(?:tab|escape|esc|(?:arrow)?(?:up|down|left|right)|page_?(?:up|down)|home|end|backspace|f5)$/iu;
const SWITCHES_WINDOW_OR_RELOADS = /^(?:alt|cmd|command|meta)\+(?:shift\+)?tab$|^(?:ctrl|control|cmd|command|meta)\+(?:shift\+)?(?:r|tab)$/iu;
const EDITS_OR_FINDS = /^(?:ctrl|control|cmd|command|meta|super|l?win)\+(?:shift\+)?(?:[acfltvxyz]|(?:arrow)?(?:up|down|left|right)|home|end)$/iu;

export const isEnter = (key: string): boolean => ENTER.test(key);

export const isOneCharacter = (key: string): boolean => /^(?:shift\+)?[^\s]$/iu.test(key);

export const keyCommits = (key: string): boolean => ![MOVES, EDITS_OR_FINDS, SWITCHES_WINDOW_OR_RELOADS].some((harmless) => harmless.test(key));
