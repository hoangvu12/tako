import { activeLocale } from "@/lib/i18n";

const KB = 1024, MB = KB * 1024, GB = MB * 1024, TB = GB * 1024;

export function formatBytes(bytes: number): string {
  const written = (value: number, digits: number) => new Intl.NumberFormat(activeLocale(), { maximumFractionDigits: digits }).format(value);
  if (Math.ceil(bytes / KB) < 1024) return `${written(Math.ceil(bytes / KB), 0)} KB`;
  if (Math.round(bytes / MB) < 1024) return `${written(bytes / MB, bytes < 10 * MB ? 1 : 0)} MB`;
  if (Math.round((bytes / GB) * 10) / 10 < 1024) return `${written(bytes / GB, 1)} GB`;
  return `${written(bytes / TB, 1)} TB`;
}
