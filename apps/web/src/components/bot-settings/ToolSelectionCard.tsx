import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { narrowsNativeTools, parseToolScope } from "../../../../../packages/shared/tool-scope";
import { TOOL_SCOPE_SUPPORT } from "../../../../../packages/shared/tool-scope-support";
import { useBotEditor } from "./BotEditorContext";
import { friendlyError } from "@/lib/plain-error";

type Draft = { custom: boolean; onlyListed: boolean; allow: string; deny: string };
const lines = (text: string) => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

/** Direct, acknowledged saves: a rejected restriction must never appear saved in the optimistic queue. */
export function useToolSelection(bot: Bot, engineKind?: string) {
  const { request } = useBotEditor();
  const saved = parseToolScope(bot.toolScope);
  const scope = saved.ok ? saved.scope : undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const pending = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const fields = draft ?? {
    custom: bot.toolScope !== undefined, onlyListed: scope?.allow !== undefined,
    allow: scope?.allow?.join("\n") ?? "", deny: scope?.deny?.join("\n") ?? "",
  };
  const proposed = fields.custom ? {
    ...(fields.onlyListed ? { allow: lines(fields.allow) } : {}), deny: lines(fields.deny),
  } : undefined;
  const parsed = parseToolScope(proposed);
  const support = TOOL_SCOPE_SUPPORT[engineKind as keyof typeof TOOL_SCOPE_SUPPORT];
  const restricted = fields.custom && (fields.onlyListed || lines(fields.deny).length > 0);
  const unavailable = restricted && support !== "native-and-mcp"
    && (support !== "mcp" || narrowsNativeTools(proposed));
  const change = (patch: Partial<Draft>) => { setDraft({ ...fields, ...patch }); setError(null); };
  const send = async (toolScope: unknown) => {
    if (bot.busy || pending.current) return;
    pending.current = true; setSaving(true); setError(null);
    try {
      await request(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ toolScope }) });
      if (alive.current) setDraft(null);
    } catch (cause) {
      if (alive.current) setError(friendlyError(cause));
    } finally {
      pending.current = false;
      if (alive.current) setSaving(false);
    }
  };
  const save = async () => {
    if (!draft || !parsed.ok) return;
    await send(parsed.scope ?? null);
  };
  /** Every current tool again, saved at once. */
  const clear = async () => {
    if (bot.toolScope === undefined) { setDraft(null); setError(null); return; }
    await send(null);
  };
  const example = engineKind === "piAgent" ? "native:read\nnative:edit\nnative:write"
    : engineKind === "grokAgent" ? "native:read_file\nnative:search_replace\nnative:write"
      : support === "mcp" ? "native:*\nmcp:mail:read_notes" : "native:ask_user\nmcp:mail:read_notes";
  const status = !saved.ok ? t("botAccess.tools.corrupt") : scope?.allow?.length === 0 ? t("botAccess.tools.none")
    : scope === undefined ? t("botAccess.tools.all") : t("botAccess.tools.customSaved");
  return { saved, scope, draft, fields, parsed, support, unavailable, saving, error, change, save, clear, example, status, empty: fields.onlyListed && lines(fields.allow).length === 0 };
}
