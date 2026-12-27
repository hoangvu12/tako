import type { InstanceInfo } from "@/state/store";
import { signInFamily } from "./engine-rail";
import { pickerGroups, type MenuGroup, type MenuStarredRow, type PickerGroupsInput } from "./simple-model-menu";

export const STARRED_TAB = "starred";

export interface PickerAiTab {
  id: string;
  accounts: MenuGroup[];
  home: number;
}

export interface ModelPickerTabs {
  tabs: PickerAiTab[];
  picked: string;
  starred: MenuStarredRow[];
  recent: MenuStarredRow[];
  hits: MenuStarredRow[] | null;
  query: string;
  follow: boolean;
  groups: MenuGroup[];
  empty: "loading" | "none" | null;
  busy: boolean;
}

const tabIdOf = (instance: InstanceInfo, groups: readonly MenuGroup[]): string => {
  const family = signInFamily(instance);
  return family && groups.filter((group) => signInFamily(group.instance) === family).length > 1 ? `family:${family}` : instance.instanceId;
};

export function modelPickerTabs(input: PickerGroupsInput): ModelPickerTabs {
  const menu = pickerGroups(input);
  const groups = menu.query ? pickerGroups({ ...input, query: "" }).groups : menu.groups;
  const ids = [...new Set(groups.map((group) => tabIdOf(group.instance, groups)))];
  const tabs = ids.map((id): PickerAiTab => {
    const accounts = groups.filter((group) => tabIdOf(group.instance, groups) === id);
    return { id, accounts, home: Math.max(0, accounts.findIndex((account) => account.instance.instanceId === input.selection.instanceId)) };
  });
  const pickedGroup = groups.find((group) => group.instance.instanceId === input.selection.instanceId);
  return {
    tabs,
    picked: pickedGroup ? tabIdOf(pickedGroup.instance, groups) : tabs[0]?.id ?? STARRED_TAB,
    starred: menu.starred,
    recent: menu.recent,
    hits: menu.query
      ? menu.groups.flatMap((group) => group.body.kind === "models" ? group.body.rows.map((row) => ({ instance: group.instance, provider: group.provider, row })) : [])
      : null,
    query: menu.query,
    follow: menu.follow,
    groups,
    empty: menu.empty,
    busy: menu.busy,
  };
}
