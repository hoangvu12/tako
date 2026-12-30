import { use, useRef, useState } from "react";

import { CloudUpload } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { InDrawer } from "@/components/molecules/Window";
import { Warning } from "../choose/ModelRow";

export function UploadAFile({ isOpening, trouble, onFile }: { isOpening: boolean; trouble: string | null; onFile(file: File): void }) {
  const isDrawer = use(InDrawer), picker = useRef<HTMLInputElement>(null);
  const [isOver, setOver] = useState(false);
  return (
    <div className="flex min-h-[326px] flex-col drawer:min-h-[388px]">
      <input ref={picker} type="file" accept="audio/*,video/*" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) onFile(file);
      }} />
      <div
        data-voice-own-drop=""
        onDragOver={(event) => { event.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          const file = event.dataTransfer.files[0];
          if (file && !isOpening) onFile(file);
        }}
        className={cn("flex flex-1 flex-col items-center justify-center gap-3 rounded-field border border-dashed px-6 text-center", isOver ? "border-ink/50 bg-fill" : "border-ink/24")}
      >
        <CloudUpload size={24} aria-hidden="true" className="text-ink-secondary" />
        <span className="flex flex-col gap-0.5">
          <span className="text-body text-ink drawer:text-lead">{t(isDrawer ? "voice.own.file" : "voice.own.drop")}</span>
          <span className="text-label text-ink-secondary drawer:text-body">{t("voice.own.findsBest")}</span>
        </span>
        <Button busy={isOpening} onClick={() => picker.current!.click()}>{t("voice.own.chooseFile")}</Button>
        {trouble && <span className="mt-1 text-pretty text-start text-label drawer:text-body"><Warning>{trouble}</Warning></span>}
      </div>
    </div>
  );
}
