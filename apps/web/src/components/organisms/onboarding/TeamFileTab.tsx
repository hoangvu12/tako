import { useRef, useState } from "react";
import { Link, UploadCloud } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { TextField } from "@/components/atoms/TextField";
import { PartTitle } from "./import-parts";

export function TeamFileTab({ link, onLink, loading, onLoad, onFile }: {
  link: string;
  onLink: (link: string) => void;
  loading: boolean;
  onLoad: () => void;
  onFile: (file: File) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <>
      <input
        ref={picker}
        type="file"
        accept=".md,.json,text/markdown,application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onFile(file);
        }}
      />
      <PartTitle className="mb-3">{t("templates.bringYourOwn")}</PartTitle>
      <div className="grid gap-5 md:grid-cols-2">
        <Pressable
          onClick={() => picker.current?.click()}
          onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) onFile(file);
          }}
          className={cn(
            "flex min-h-56 flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors",
            dragging ? "border-accent bg-accent/5" : "border-transparent bg-raised/20 hover:bg-raised/35",
          )}
        >
          <UploadCloud size={27} className="text-accent" />
          <span className="mt-3 text-body font-medium text-ink">{t("templates.chooseFile")}</span>
          <span className="mt-1 text-label text-ink-secondary">{t("templates.dropFile")}</span>
        </Pressable>

        <div className="flex min-h-56 flex-col justify-center px-6">
          <Link size={25} className="text-ink-secondary" />
          <h3 className="mt-3 text-body font-medium text-ink">{t("templates.loadLink")}</h3>
          <p className="mt-1 text-label leading-relaxed text-ink-secondary">{t("templates.linkHint")}</p>
          <div className="mt-4 flex gap-2">
            <TextField value={link} onValueChange={onLink} onEnter={onLoad} placeholder={t("templates.linkPlaceholder")} aria-label={t("templates.linkUrl")} className="min-w-0 flex-1" />
            <Button look="primary" busy={loading} onClick={onLoad} disabled={!link.trim()}>{t("templates.load")}</Button>
          </div>
        </div>
      </div>
    </>
  );
}
