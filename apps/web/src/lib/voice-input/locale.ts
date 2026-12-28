export function dictationLocale(appLanguage: string, deviceLanguages: readonly string[]): string {
  const app = appLanguage.trim();
  const base = app.split("-")[0]!.toLowerCase();
  if (!base) return deviceLanguages[0] ?? "";
  if (app.includes("-")) return app;
  return deviceLanguages.find((tag) => tag.split("-")[0]!.toLowerCase() === base && tag.includes("-")) ?? base;
}
