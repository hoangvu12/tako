import type { Answer, Door } from "../../../../packages/shared/ways-in.ts";
import { ACTION_CATALOG, findAction } from "../../action-catalog/index.ts";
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

export interface Score { byABot: number; needsThePerson: number; notAPersons: number; open: number }

const onlyReads = (way: string) => way.startsWith("GET ");

export function score({ ways, answers, byAnActionsOwnRoute = new Map() }: Counted): Score {
  const total: Score = { byABot: 0, needsThePerson: 0, notAPersons: 0, open: 0 };
  for (const [way, actions] of byAnActionsOwnRoute) {
    if (onlyReads(way)) continue;
    if (actions.some(({ id }) => findAction(id)!.personOnly === null)) total.byABot += 1;
    else total.needsThePerson += 1;
  }
  for (const way of ways) {
    if (onlyReads(way)) continue;
    const answer = answers[way];
    if (!answer) total.open += 1;
    else if ("person" in answer) total.needsThePerson += 1;
    else if ("notAPersons" in answer) total.notAPersons += 1;
    else total.byABot += 1;
  }
  return total;
}

export function scoreTable(scores: Readonly<Partial<Record<Door, Score>>>): string {
  const rows = Object.entries(scores);
  const all = rows.map(([, one]) => one).reduce((sum, one) => ({ byABot: sum.byABot + one.byABot, needsThePerson: sum.needsThePerson + one.needsThePerson, notAPersons: sum.notAPersons + one.notAPersons, open: sum.open + one.open }));
  const line = (name: string, one: Score) => {
    const aPersons = one.byABot + one.needsThePerson + one.open;
    const covered = aPersons ? `${(100 * (aPersons - one.open) / aPersons).toFixed(1)}%` : "-";
    return [name.padEnd(16), String(one.byABot).padStart(5), String(one.needsThePerson).padStart(7), String(one.open).padStart(5), covered.padStart(8), String(one.notAPersons).padStart(13)].join(" ");
  };
  return [
    "Ways a person can change the app",
    `${"door".padEnd(16)}   bot  person  open  covered  not a person's`,
    ...rows.map(([door, one]) => line(door, one)),
    line("all", all),
  ].join("\n");
}
