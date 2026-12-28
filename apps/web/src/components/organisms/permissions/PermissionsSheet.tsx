import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { Card } from "@/components/molecules/RowGroup";
import { NavRow } from "@/components/molecules/Row";
import { SwitchRow } from "@/components/molecules/ControlRows";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function PermissionsSheet({ bot, derived }: { bot: Bot; derived: Derived }) {
  const { patch, canCoordinate, currentChief } = derived;
  const { state } = useStore();
  const peerNames = Array.isArray(bot.peers) ? bot.peers.flatMap((id) => state.bots.find((other) => other.id === id && !other.hidden)?.name ?? []) : null;
  const otherChief = currentChief && currentChief.id !== bot.id ? currentChief : null;

  return (
    <>
      <Card data-sheet-group="chief">
        <SwitchRow
          data-sheet-row="chief"
          title={t("botPanel.ui.permissionsChiefTitle")}
          hint={!canCoordinate ? t("botPanel.sheet.chiefNoModel")
            : !bot.chiefOfStaff && otherChief ? t("botPanel.sheet.chiefTakesOver", { current: otherChief.name })
              : t("botPanel.sheet.chiefHint")}
          label={t("botPanel.ui.permissionsChiefTitle")}
          checked={Boolean(bot.chiefOfStaff)}
          disabled={!bot.chiefOfStaff && !canCoordinate}
          onChange={() => patch({ chiefOfStaff: !bot.chiefOfStaff })}
        />
      </Card>

      {peerNames && (
        <Card label={t("botPanel.sheet.peers")} data-sheet-group="peers">
          <NavRow
            drill={false}
            data-sheet-row="peers-only"
            title={peerNames.length ? t("botPanel.sheet.peersOnly", { names: peerNames.join(", ") }) : t("permissions.peers.none")}
            value={t("botPanel.sheet.allowAll")}
            onClick={() => patch({ peers: null, acknowledgePeerScope: true })}
          />
        </Card>
      )}
    </>
  );
}
