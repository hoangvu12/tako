export const POINT_KEYS = Object.freeze({
  "alt-space": Object.freeze({ accelerator: "Alt+Space", label: "Alt+Space" }),
  "ctrl-shift-space": Object.freeze({ accelerator: "Control+Shift+Space", label: "Ctrl+Shift+Space" }),
  "alt-shift-space": Object.freeze({ accelerator: "Alt+Shift+Space", label: "Alt+Shift+Space" }),
  "ctrl-alt-space": Object.freeze({ accelerator: "Control+Alt+Space", label: "Ctrl+Alt+Space" }),
});
export const DEFAULT_POINT_KEY = "alt-space";
export const isPointKey = (id) => typeof id === "string" && Object.hasOwn(POINT_KEYS, id);
