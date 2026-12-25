import type { Answer, Door } from "../../../../packages/shared/ways-in.ts";
import { ACTION_CATALOG } from "../../action-catalog/index.ts";
import { BOT_FIELD_ANSWERS, botFieldWays } from "./answers-bot-fields.ts";
import { DESKTOP_ANSWERS, LIVE_ANSWERS, SHELL_ANSWERS } from "./answers-desktop.ts";
import { API_ANSWERS, OTHER_ANSWERS } from "./answers-server.ts";
import { TYPED_ANSWERS } from "./answers-typed.ts";
import { apiWays, otherWays } from "./read-addresses.ts";
import { desktopWays, shellWays } from "./read-desktop.ts";
import { PHONE_ANSWERS, phoneWays } from "./phone.ts";
import { liveWays } from "./read-live.ts";
import { typedWays } from "./read-typed.ts";
import { SAVED_ANSWERS, savedWays } from "./saved.ts";
import { SETTING_ANSWERS, settingWays, settingsActionsChange } from "./settings.ts";

export interface Counted {
  ways: readonly string[];
  answers: Readonly<Record<string, Answer>>;
  byAnActionsOwnRoute?: ReadonlyMap<string, readonly { id: string }[]>;
}

const api = (): Counted => {
  const { counted, done } = apiWays(ACTION_CATALOG);
  const settings = settingWays();
  const changed = settingsActionsChange(settings, ACTION_CATALOG);
  return {
    ways: [...counted, ...botFieldWays(), ...settings.filter((way) => !changed.has(way))],
    answers: { ...API_ANSWERS, ...BOT_FIELD_ANSWERS, ...SETTING_ANSWERS },
    byAnActionsOwnRoute: new Map([...done, ...changed]),
  };
};

export const countDoors = (): Record<Door, Counted> => ({
  api: api(),
  "other-addresses": { ways: otherWays(), answers: OTHER_ANSWERS },
  desktop: { ways: desktopWays(), answers: DESKTOP_ANSWERS },
  saved: { ways: savedWays(), answers: SAVED_ANSWERS },
  phone: { ways: phoneWays(), answers: PHONE_ANSWERS },
  live: { ways: liveWays(), answers: LIVE_ANSWERS },
  "desktop-shell": { ways: shellWays(), answers: SHELL_ANSWERS },
  typed: { ways: typedWays(), answers: TYPED_ANSWERS },
});
