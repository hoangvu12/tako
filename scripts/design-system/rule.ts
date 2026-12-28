import { readFileSync } from "node:fs";

export const PARTS = ["apps/web/src/components/atoms/**", "apps/web/src/components/molecules/**"];
export const REACHES_UP: readonly string[] = JSON.parse(readFileSync(new URL("reaches-up.json", import.meta.url), "utf8")).parts;

export const UI_SDK_IMPORTS = {
  group: ["@ui-sdk/*", "@ui-sdk/*/**"],
  message: "Use the part from apps/web/src/components/atoms or molecules (docs/design-system.md names them). Missing? Build it there on UI SDK.",
};
export const UPWARD_IMPORTS = {
  group: ["**/organisms/**", "**/state/**"],
  message: "An atom or molecule takes plain values as props: let the organism that uses it read the state and pass them in.",
};
