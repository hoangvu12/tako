import type { AmbientLabel } from "./labels";

export type AmbientLabels = Partial<Record<AmbientLabel, string>>;

export function say(labels: AmbientLabels, key: AmbientLabel, params?: Record<string, string | number>): string {
  const template = labels[key] ?? "";
  return params ? template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : template;
}
