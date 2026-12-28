import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { modelsPageHere } from "@/lib/open-settings";
import type { KeyId } from "./key-catalog";
import { openKeySettings } from "./key-focus";
import { TextButton } from "@/components/atoms/TextButton";

export function KeysLink({ id, purpose }: { id: KeyId; purpose?: KeyId }) {
  const { dispatch } = useStore();
  if (!modelsPageHere()) return null;
  return (
    <TextButton look="accent" data-keys-link={purpose ?? id} onClick={() => dispatch(openKeySettings(id, purpose))} className="-mx-1.5">
      {t("keys.openPage")}
    </TextButton>
  );
}
