import { useEffect, useState } from "react";

import { BOT_PROFILE_LIMITS } from "../../../../packages/shared/bot-profile";
import { cn } from "@/lib/cn";
import { soulPatchFor, utf8Bytes } from "@/lib/soul";
import { useStore, type Bot } from "@/state/store";
import { useBotEditor } from "./bot-settings/BotEditorContext";
import { inputCls } from "./bot-settings/field";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";

type SoulRead = { soul: string; revision: string; bytes: number; limit: number; file: string; drift: boolean; fileText?: string };

export function SoulField({
  bot,
  onPatch,
  label,
  placeholder,
}: {
  bot: Bot;
  onPatch: (patch: { soul?: string; description?: string }) => void;
  label: string;
  placeholder: string;
}) {
  const { dispatch, flushBotPatches } = useStore();
  const { request: api } = useBotEditor();
  const limit = BOT_PROFILE_LIMITS.soul;
  const [draft, setDraft] = useState(bot.soul ?? "");
  const [info, setInfo] = useState<SoulRead | null>(null);
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    setDraft(bot.soul ?? "");
  }, [bot.id, bot.soul]);

  const refresh = () => {
    return flushBotPatches(bot.id)
      .then(() => api(`/api/bots/${bot.id}/soul`))
      .then((read: SoulRead) => setInfo(read))
      .catch(() => setInfo(null));
  };
  useEffect(() => { void refresh(); }, [bot.id, bot.soulDrift, flushBotPatches]);

  const bytes = utf8Bytes(draft);
  const over = bytes > limit;
  const change = (value: string) => {
    setDraft(value);
    const patch = soulPatchFor(value, limit);
    if (patch) onPatch(patch);
  };
  const resolve = async (action: "apply-file" | "discard-file") => {
    if (resolving || !info?.revision || typeof info.fileText !== "string") return;
    setResolving(true);
    try {
      await flushBotPatches(bot.id);
      await api(`/api/bots/${bot.id}/soul/${action}`, {
        method: "POST",
        body: JSON.stringify({ fileText: info.fileText, expectedRevision: info.revision }),
      });
    } catch (error: unknown) {
      dispatch({ type: "error", message: friendlyError(error) });
    } finally {
      await refresh();
      setResolving(false);
    }
  };

  return (
    <div className="block">
      <label htmlFor={`bot-soul-${bot.id}`} className="mb-1.5 flex text-[12px] text-ink-secondary">{label}</label>
      {info?.drift && (
        <div className="mb-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[12px] text-ink">
          <div className="font-medium">{t("botIdentity.soul.externalEdit")}</div>
          <div className="mt-1 text-ink-secondary">
            {t("botIdentity.soul.externalEditHelp")} {t("botIdentity.soul.fileLabel")} <span className="break-all">{info.file}</span>
          </div>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-control p-2 text-[12px]">{info.fileText}</pre>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={resolving} onClick={() => void resolve("apply-file")} className="rounded-lg bg-ink px-3 py-1.5 text-[12px] font-medium text-app hover:bg-ink/85 disabled:opacity-50">
              {t("botIdentity.soul.useFile")}
            </button>
            <button type="button" disabled={resolving} onClick={() => void resolve("discard-file")} className="rounded-lg bg-control px-3 py-1.5 text-[12px] text-ink hover:bg-raised-hover disabled:opacity-50">
              {t("botIdentity.soul.keepSaved")}
            </button>
          </div>
        </div>
      )}
      <textarea
        id={`bot-soul-${bot.id}`}
        className={cn(
          inputCls,
          "min-h-[140px] resize-y rounded-xl text-[14px] leading-relaxed",
          over && "ring-2 ring-red-500/60",
        )}
        placeholder={placeholder}
        aria-invalid={over || undefined}
        disabled={resolving}
        value={draft}
        onChange={(e) => change(e.target.value)}
      />
      {over && <div className="mt-1.5 flex justify-end text-[11px] font-medium tabular-nums text-red-500">
        {bytes.toLocaleString()} / {limit.toLocaleString()} bytes (not saved)
      </div>}
    </div>
  );
}
