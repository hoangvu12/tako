import { t } from "@/lib/i18n";

const ACTION_TOOLS = new Set(["read_app_action", "run_app_action"]);

export interface AppToolCall { tool: string; app?: string; action?: string }

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const labels = new Map<string, string>();
export function nameApps(apps: readonly { id: string; label: string }[]): void {
  for (const { id, label } of apps) labels.set(id, label);
}

export function capitalsLabel(name: string): string | undefined {
  const words = /^[A-Z][A-Z0-9]*_([A-Z0-9_]+)$/.exec(name)?.[1]?.replace(/_+/g, " ").trim().toLowerCase();
  return words ? sentence(words) : undefined;
}

export function appLabel(app: string): string {
  return labels.get(app) ?? sentence(app.replace(/[_-]+/g, " "));
}

export function actionWords(action: string, app = ""): string {
  const flat = (text: string) => text.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const words = action.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-.\s]+/g, " ").trim().toLowerCase().split(" ");
  const prefix = flat(app);
  for (let count = 1; prefix && count < words.length; count += 1) {
    if (flat(words.slice(0, count).join("")) === prefix) return sentence(words.slice(count).join(" "));
  }
  return sentence(words.join(" "));
}

export function appToolCall(name: string, input?: string): AppToolCall | null {
  const tool = /^(?:mcp__apps__|apps[_./:])([a-z_]+)$/.exec(name)?.[1] ?? name;
  if (!ACTION_TOOLS.has(tool) && tool !== "find_app_actions" && tool !== "connect_apps") return null;
  try {
    const { app, action } = JSON.parse(input ?? "") as { app?: unknown; action?: unknown };
    return { tool, ...(typeof app === "string" && app ? { app } : {}), ...(typeof action === "string" && action ? { action } : {}) };
  } catch {
    return { tool };
  }
}

export function appToolWords(name: string, input?: string): string | undefined {
  const call = appToolCall(name, input);
  if (!call) return capitalsLabel(name.replace(/^mcp__[^_]+__/, ""));
  if (call.tool === "connect_apps") return t("toolStep.connectApps");
  if (call.tool === "find_app_actions") return t("toolStep.findAppActions");
  if (!call.app || !call.action) return t("toolStep.useApp");
  return `${appLabel(call.app)}: ${actionWords(call.action, call.app)}`;
}
