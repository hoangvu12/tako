import { t } from "@/lib/i18n";
import { effectiveLanguage, useLanguageChoice, setLanguageChoice } from "@/lib/language-preference";
import { localeChoices } from "@/locales";
import { useStore } from "@/state/store";
import { Sheet } from "../Sheet";
import { PickList } from "./PickList";

export function LanguagePage() {
  const { state } = useStore();
  const language = effectiveLanguage(useLanguageChoice(), state.config?.language);
  return (
    <Sheet open onClose={() => {}} title={t("mobile.settings.language")}>
      <div className="px-4">
        <PickList label={t("mobile.settings.language")} picked={language} onPick={setLanguageChoice}
          choices={[{ value: "", label: t("mobile.settings.system") }, ...localeChoices.map(({ code, label }) => ({ value: code, label }))]} />
      </div>
    </Sheet>
  );
}
