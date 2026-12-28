import { t } from "@/lib/i18n";
import { Sheet } from "./Sheet";
import { PickList } from "./sheets/PickList";

export function MoveToSheet({ open, folders, current, onMove, onClose }: {
  open: boolean;
  folders: readonly string[];
  current: string;
  onMove: (folder: string) => void;
  onClose: () => void;
}) {
  const places = [...folders.map((name) => ({ value: name, label: name })), { value: "", label: t("mobile.home.chats") }];
  return (
    <Sheet open={open} onClose={onClose} title={t("sidebar.grok.moveTo")}>
      <div className="px-4">
        <PickList label={t("sidebar.grok.moveTo")} picked={current} choices={places.map(({ value, label }) => ({ value, label: <span className="block truncate">{label}</span> }))}
          onPick={(folder) => { if (folder !== current) onMove(folder); onClose(); }} />
      </div>
    </Sheet>
  );
}
