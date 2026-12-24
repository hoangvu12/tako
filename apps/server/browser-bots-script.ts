const RAN = "__takoBotsScriptRan";

/** Security: nothing a script does later takes this off its document. */
const MARK = `try { Object.defineProperty(document, "${RAN}", { value: true }); Object.defineProperty(top.document, "${RAN}", { value: true }); } catch {} `;

export const markedBotsScript = (script: string) => MARK + script;

export const BOTS_SCRIPT_RAN_AT = `document.${RAN} === true ? location.href : ""`;
