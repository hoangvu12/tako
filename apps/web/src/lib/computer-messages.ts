import { t } from "./i18n";
import type { LocaleKey } from "@/locales";
import { friendlyError } from "@/lib/plain-error";

const RAW_OUTPUT = /[\r\n]|error response from daemon|failed to solve|\bERROR:|manifest unknown|access to the resource is denied|sha256:|ghcr\.io|docker\.io|moby\/|buildkit|buildx|\bexit (?:status|code)\b|unexpected docker|stderr|traceback|\b(?:ECONN[A-Z]+|ENOENT|EACCES|EPIPE|ETIMEDOUT)\b|(?:^|\s)\/(?:usr|var|run|tmp|home|etc|opt)\//i;

function looksRaw(text: string): boolean {
  return text.length > 280 || RAW_OUTPUT.test(text);
}

function shownProblem(problem: string): string {
  return looksRaw(problem) ? t("computer.err.screenUnavailable") : problem;
}

export class LocalizedPanelError extends Error {
  constructor(
    readonly key: LocaleKey,
    readonly problem?: string | null,
    readonly fallbackKey?: LocaleKey,
  ) {
    super(key);
  }
}

export function panelErrorText(error: Error | string | null): string | null {
  if (error instanceof LocalizedPanelError) {
    return t(error.key, error.fallbackKey ? { problem: error.problem ? shownProblem(error.problem) : t(error.fallbackKey) } : undefined);
  }
  const problem = error instanceof Error ? error.message : error;
  return problem ? friendlyError(shownProblem(problem)) : null;
}
