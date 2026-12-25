import { actionWordsWithoutAppName, usedActionNamed } from "../../packages/shared/own-apps.ts";
import { builtInCatalog } from "./app-actions/catalog.ts";

const APP_NAME_EXCEPTIONS: Record<string, string> = { twitter: "X", highlevel: "HighLevel", youtube: "YouTube", onedrive: "OneDrive" };

function humanize(raw: string): string {
  const spaced = raw
    .replace(/_+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : raw;
}

export function toolkitName(app: string): string {
  const id = app.toLowerCase();
  return APP_NAME_EXCEPTIONS[id] ?? builtInCatalog().apps.find((one) => one.id === id)?.label ?? id.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const EARLIER_ACTION_NAME = /^([A-Z][A-Z0-9]+)_([A-Z0-9_]+)$/;

export function describeTool(name: string): { app: string | null; label: string } {
  const used = usedActionNamed(name);
  if (used) return { app: toolkitName(used.app), label: humanize(actionWordsWithoutAppName(used).join("_")) };

  const older = EARLIER_ACTION_NAME.exec(name);
  if (older) return { app: toolkitName(older[1]), label: humanize(older[2]) };

  return { app: null, label: humanize(name) };
}
