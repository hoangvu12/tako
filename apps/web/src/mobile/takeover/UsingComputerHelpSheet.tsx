import type { ReactNode } from "react";
import { Eye, ChevronsUpDown, MousePointer2, ZoomIn, Keyboard, ClipboardList, CornerUpLeft } from "../../icons";
import { t } from "@/lib/i18n";
import { Sheet } from "../Sheet";
import { ItemRow } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { RightClickGlyph, TrackpadGlyph } from "./glyphs";

interface HelpRow {
  icon: ReactNode;
  title: string;
  body: string;
}

interface HelpSection {
  heading: string;
  rows: readonly HelpRow[];
}

function buildHelpSections(): readonly HelpSection[] {
  return [
    {
      heading: t("desktopViewer.help.movingAround"),
      rows: [
        { icon: <Eye />, title: t("desktopViewer.help.takeControlTitle"), body: t("desktopViewer.help.takeControlBody") },
        { icon: <ChevronsUpDown />, title: t("desktopViewer.help.scrollTitle"), body: t("desktopViewer.help.scrollBody") },
        { icon: <MousePointer2 />, title: t("desktopViewer.help.clickDragTitle"), body: t("desktopViewer.help.clickDragBody") },
        { icon: <RightClickGlyph />, title: t("desktopViewer.help.rightClickTitle"), body: t("desktopViewer.help.rightClickBody") },
        { icon: <ZoomIn />, title: t("desktopViewer.help.zoomInTitle"), body: t("desktopViewer.help.zoomInBody") },
      ],
    },
    {
      heading: t("desktopViewer.help.typingClipboard"),
      rows: [
        { icon: <Keyboard />, title: t("desktopViewer.help.typeTitle"), body: t("desktopViewer.help.typeBody") },
        { icon: <ClipboardList />, title: t("desktopViewer.help.copyPasteTitle"), body: t("desktopViewer.help.copyPasteBody") },
      ],
    },
    {
      heading: t("desktopViewer.help.pointerEasier"),
      rows: [
        { icon: <TrackpadGlyph />, title: t("desktopViewer.help.trackpadTitle"), body: t("desktopViewer.help.trackpadBody") },
      ],
    },
    {
      heading: t("desktopViewer.help.handingBack"),
      rows: [
        { icon: <CornerUpLeft />, title: t("desktopViewer.help.doneTitle"), body: t("desktopViewer.help.doneBody") },
      ],
    },
  ];
}

export function UsingComputerHelpSheet({ open = true, onClose }: { open?: boolean; onClose: () => void }) {
  const sections = buildHelpSections();
  return (
    <Sheet open={open} onClose={onClose} title={t("desktopViewer.help")} full layerClassName="z-[80]">
      <div data-takeover-help-sheet="">
        <PanelSections className="gap-7 px-4 pb-6">
          {sections.map((section) => (
            <Card key={section.heading} label={section.heading}>
              {section.rows.map((row) => (
                <ItemRow key={row.title} leading={<span className="text-ink-secondary [&>svg]:size-5">{row.icon}</span>} title={row.title} hint={row.body} />
              ))}
            </Card>
          ))}
        </PanelSections>
      </div>
    </Sheet>
  );
}
