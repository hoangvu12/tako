import type { OnePasswordStatus } from "../../../../packages/shared/logins";
import { t } from "@/lib/i18n";

export function onePasswordSummary({ vaults, items = 0 }: OnePasswordStatus): string {
  return t(items === 1 ? "settings.logins.onePassword.connected.one" : "settings.logins.onePassword.connected", {
    vaults: vaults?.map((vault) => vault.title).join(", ") || "-", count: items,
  });
}
