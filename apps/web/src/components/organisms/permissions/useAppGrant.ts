import { useState } from "react";

import { useAppActions } from "@/state/server-data/app-catalog";
import { connectorServiceAccess, unknownGrantActions, withServiceGrant } from "@/lib/connector-grants";
import type { Bot } from "@/state/store";
import type { AppEffect } from "../../../../../../packages/shared/connected-apps";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";

type Patch = ReturnType<typeof useBotSettingsDerived>["patch"];

export function useAppGrant({ bot, patch, app, apps }: { bot: Bot; patch: Patch; app: string; apps: string[] }) {
  const { value: actions, failed, askAgain } = useAppActions(app);
  const [search, setSearch] = useState("");
  const [lastChosen, setLastChosen] = useState<string[]>([]);

  const record = bot.connectorTools;
  const access = connectorServiceAccess(record, app);
  const grant = record?.[app];
  const removedActions = actions ? unknownGrantActions(record, app, actions) : [];
  const selected = grant && grant.tools !== "*" ? grant.tools.filter((name) => !removedActions.includes(name)) : [];
  const all = access.level === "all";
  const apply = (next: { tools: "*" | string[] } | null) => {
    const value = withServiceGrant(record, app, next, apps);
    if (value !== undefined) patch({ connectorTools: value });
  };
  const choose = (names: string[]) => {
    if (names.length) setLastChosen(names);
    apply(names.length ? { tools: names } : null);
  };
  const needle = search.trim().toLowerCase();
  const matches = (actions ?? []).filter((action) => !needle || `${action.label} ${action.about}`.toLowerCase().includes(needle));
  return {
    actions, failed: failed && actions === null, access, all, selected, removedActions, search, setSearch, matches,
    needsPicking: removedActions.length > 0 && selected.length === 0,
    retry: () => void askAgain(),
    toggleAll: () => { if (all) choose(lastChosen); else apply({ tools: "*" }); },
    toggle: (name: string) => choose(selected.includes(name) ? selected.filter((one) => one !== name) : [...selected, name]),
    addAll: (effect: AppEffect) => choose([...new Set([...selected, ...(actions ?? []).filter((action) => action.effect === effect).map((action) => action.name)])]),
  };
}
