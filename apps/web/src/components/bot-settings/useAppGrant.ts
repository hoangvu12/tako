import { useEffect, useState } from "react";

import { loadAppActions } from "@/lib/app-listings";
import { connectorServiceAccess, unknownGrantActions, withServiceGrant } from "@/lib/connector-grants";
import { THIS_DEVICE } from "@/lib/device-facts";
import type { Bot } from "@/state/store";
import type { AppActionListing, AppEffect } from "../../../../../packages/shared/connected-apps";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

type Patch = ReturnType<typeof useBotSettingsDerived>["patch"];

/** One app's exact actions for one bot. `lost` are saved names the app no longer has: they allow nothing until the person
 * picks again. */
export function useAppGrant({ bot, patch, app, apps }: { bot: Bot; patch: Patch; app: string; apps: string[] }) {
  const deviceId = bot.device?.id ?? THIS_DEVICE;
  const [actions, setActions] = useState<AppActionListing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [search, setSearch] = useState("");
  const [lastChosen, setLastChosen] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    loadAppActions(app, deviceId).then((found) => { if (alive) setActions(found); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [app, deviceId, tries]);

  const record = bot.connectorTools;
  const access = connectorServiceAccess(record, app);
  const grant = record?.[app];
  const lost = actions ? unknownGrantActions(record, app, actions) : [];
  const selected = grant && grant.tools !== "*" ? grant.tools.filter((name) => !lost.includes(name)) : [];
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
    actions, failed, access, all, selected, lost, search, setSearch, matches,
    needsPicking: lost.length > 0 && selected.length === 0,
    retry: () => setTries((count) => count + 1),
    toggleAll: () => { if (all) choose(lastChosen); else apply({ tools: "*" }); },
    toggle: (name: string) => choose(selected.includes(name) ? selected.filter((one) => one !== name) : [...selected, name]),
    addAll: (effect: AppEffect) => choose([...new Set([...selected, ...(actions ?? []).filter((action) => action.effect === effect).map((action) => action.name)])]),
  };
}
