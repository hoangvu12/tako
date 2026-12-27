import { t } from "@/lib/i18n";
import type { SavedSecretSummary } from "../../../../../packages/shared/saved-secrets";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRemovals, type Removals } from "./removals";
import { useRead, type Shown } from "./use-read";

interface SavedSecrets {
  secrets: SavedSecretSummary[];
}

const A_HOME_ON_ANOTHER_DEVICE_SENDS_NO_EVENT_MS = 60_000;
const SAVED_SECRETS: Read<SavedSecrets> = {
  path: "/api/saved-secrets",
  due: { on: ["saved-secrets"], afterMs: A_HOME_ON_ANOTHER_DEVICE_SENDS_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as SavedSecrets, "secrets"),
};

export const useSavedSecrets = (isWanted = true): Shown<SavedSecrets> => useRead(isWanted ? SAVED_SECRETS : null);
export const useSecretRemovals = (): Removals => useRemovals(SAVED_SECRETS, "saved-secrets", t("mobile.vault.deleteError"),
  (kept, id) => ({ secrets: kept.secrets.filter((secret) => secret.id !== id) }));
