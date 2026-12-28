import { useEffect, useState } from "react";

import { BOT_PROFILE_LIMITS } from "../../../../../../packages/shared/bot-profile";
import { soulPatchFor, utf8Bytes } from "@/lib/soul";
import { useSoulFile } from "@/state/server-data/soul-file";
import { useStore, type Bot } from "@/state/store";
import { TextArea } from "@/components/atoms/TextArea";
import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";

export function SoulField({
  bot,
  onPatch,
  label,
  placeholder,
}: {
  bot: Bot;
  onPatch: (patch: { soul: string }) => void;
  label: string;
  placeholder: string;
}) {
  const { dispatch, flushBotPatches } = useStore();
  const { file, failed, use } = useSoulFile(bot.id, bot.soulDrift === true);
  const limit = BOT_PROFILE_LIMITS.soul;
  const [draft, setDraft] = useState(bot.soul ?? "");
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    setDraft(bot.soul ?? "");
  }, [bot.id, bot.soul]);

  const bytes = utf8Bytes(draft);
  const over = bytes > limit;
  const change = (value: string) => {
    setDraft(value);
    const patch = soulPatchFor(value, limit);
    if (patch) onPatch(patch);
  };
  const resolve = async (which: "file" | "saved") => {
    setResolving(true);
    try {
      await flushBotPatches(bot.id);
      await use(which, draft);
    } catch (error: unknown) {
      dispatch({ type: "error", message: friendlyError(error) });
    } finally {
      setResolving(false);
    }
  };
  const differs = file ? file.drift : bot.soulDrift === true && !failed;

  return (
    <div className="block">
      <label htmlFor={`bot-soul-${bot.id}`} className="mb-1.5 block text-small text-ink-secondary">{label}</label>
      {differs && (
        <div className="mb-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[12px] text-ink">
          <div className="font-medium">{t("botIdentity.soul.externalEdit")}</div>
          <div className="mt-1 text-ink-secondary">
            {t("botIdentity.soul.externalEditHelp")} {t("botIdentity.soul.fileLabel")} <span className="break-all">{file?.file}</span>
          </div>
          <pre className="mt-2 h-40 overflow-auto whitespace-pre-wrap rounded bg-control p-2 text-[12px]">{file?.fileText}</pre>
          <div className="mt-2 flex gap-2">
            <Button size="row" look="primary" disabled={resolving || !file} onClick={() => void resolve("file")}>
              {t("botIdentity.soul.useFile")}
            </Button>
            <Button size="row" disabled={resolving || !file} onClick={() => void resolve("saved")}>
              {t("botIdentity.soul.keepSaved")}
            </Button>
          </div>
        </div>
      )}
      <TextArea
        id={`bot-soul-${bot.id}`}
        size="card"
        grows
        rows={6}
        placeholder={placeholder}
        wrong={over}
        disabled={resolving}
        value={draft}
        onValueChange={change}
      />
      {over && <p className="m-0 mt-1.5 text-end text-note font-medium tabular-nums text-danger">
        {bytes.toLocaleString()} / {limit.toLocaleString()} bytes (not saved)
      </p>}
    </div>
  );
}
