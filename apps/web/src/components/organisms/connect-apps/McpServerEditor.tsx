import { useId, useState } from "react";
import { ChevronDown, ChevronRight } from "@/icons";

import { cn } from "@/lib/cn";
import { Button } from "@/components/atoms/Button";
import { PasswordField } from "@/components/atoms/PasswordField";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { TextArea } from "@/components/atoms/TextArea";
import { TextButton } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { FIELD_LABEL } from "@/components/atoms/field-look";
import { t } from "@/lib/i18n";
import { readMcpPaste, type McpPasteError } from "@/lib/mcp-paste";

import { McpResultBudgetField, withResultBudget, type McpMessage } from "./McpResultBudgetField";
import { McpSecretRows } from "./McpSecretRows";
import { Problem } from "@/components/molecules/Problem";
import { fieldRowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { Dropdown } from "@/components/molecules/Dropdown";
import { draftBody, draftFor, draftFromPaste, emptyDraft, isRemoteMcpListing, type McpDraft, type McpServerListing } from "./mcp-draft";

export interface McpServerSubmission {
  name: string;
  body: Record<string, unknown>;
}

const LABEL = cn(FIELD_LABEL, "block");
const NOTE = "mt-1 block px-2.5 drawer:px-(--field-x,16px) text-small text-ink-secondary";
const MISSING = "mt-1 block px-2.5 drawer:px-(--field-x,16px) text-small text-warning";

function where(draft: McpDraft): string {
  if (draft.transport === "stdio") return draft.command;
  try { return new URL(draft.url).host; } catch { return draft.url; }
}

export function McpServerEditor({ server, fixKeys = false, taken, botChoices, saving, locked, onCancel, onSubmit }: {
  server?: McpServerListing;
  fixKeys?: boolean;
  taken: readonly string[];
  botChoices: ReadonlyArray<{ id: string; name: string }>;
  saving: boolean;
  locked: boolean;
  onCancel: () => void;
  onSubmit: (items: McpServerSubmission[]) => void;
}) {
  const adding = !server;
  const secretId = useId();
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<McpDraft[]>(() => server ? [draftFor(server)] : []);
  const [pasteError, setPasteError] = useState<McpPasteError | null>(null);
  const keysOnly = fixKeys && server !== undefined && isRemoteMcpListing(server);
  const [details, setDetails] = useState(!adding && !keysOnly);
  const [onlyBot, setOnlyBot] = useState(server?.bot ?? "");
  const choices = onlyBot && !botChoices.some((bot) => bot.id === onlyBot) ? [...botChoices, { id: onlyBot, name: onlyBot }] : botChoices;
  const [error, setError] = useState<McpMessage | null>(null);
  const draft = drafts.length === 1 ? drafts[0]! : null;
  const setDraft = (update: (current: McpDraft) => McpDraft) => setDrafts((current) => current.length === 1 ? [update(current[0]!)] : current);
  const savedOAuth = server && isRemoteMcpListing(server) ? server.oauth : undefined;
  const secretKept = Boolean(savedOAuth?.clientSecretConfigured && !draft?.oauthForgetSecret);

  const paste = (value: string) => {
    setText(value);
    setError(null);
    const read = readMcpPaste(value, taken);
    setPasteError(read && !read.ok ? read.error : null);
    setDrafts((current) => read?.ok ? read.servers.map(draftFromPaste) : !details ? [] : current.length === 1 ? current : [emptyDraft()]);
  };

  const submit = () => {
    const items: McpServerSubmission[] = [];
    for (const each of drafts) {
      const prepared = withResultBudget(each.resultBudget, () => draftBody(each, server));
      if (!prepared.ok) { setError(prepared.error); return; }
      const changedBot = onlyBot === (server?.bot ?? "") ? {} : { bot: onlyBot || null };
      items.push({ name: each.name.trim(), body: { ...prepared.body, ...changedBot } });
    }
    setError(null);
    onSubmit(items);
  };

  const missing = !details && drafts.some((each) => each.urlGap || each.headers.some((row) => row.gap) || each.env.some((row) => row.gap));

  return (
    <Rows data-mcp-editor=""><div className={cn(fieldRowCls, "gap-0")}>
      <div className="px-2.5 drawer:px-(--field-x,16px) text-label font-medium text-ink">{adding ? t("mcp.editorNew") : t(keysOnly ? "mcp.fixKeys.title" : "mcp.editorEdit", { name: server.name })}</div>
      {keysOnly && draft && !details && (
        <div className="mt-3 space-y-3">
          <p className="m-0 px-2.5 drawer:px-(--field-x,16px) text-small text-ink-secondary">{t("mcp.fixKeys.hint")}</p>
          {draft.headers.some((row) => row.name.trim())
            ? <McpSecretRows kind="header" valuesOf="named" placeholder={t("mcp.fixKeys.placeholder")} rows={draft.headers} onChange={(headers) => setDraft((current) => ({ ...current, headers }))} />
            : <McpSecretRows kind="header" rows={draft.headers} onChange={(headers) => setDraft((current) => ({ ...current, headers }))} />}
        </div>
      )}
      {adding && (
        <label className="mt-3 block">
          <span className={LABEL}>{t("mcp.paste.prompt")}</span>
          <TextArea autoFocus aria-label={t("mcp.paste.label")} value={text} onValueChange={paste} spellCheck={false} rows={3} placeholder="https://mcp.example.com/mcp" className="mt-1" />
        </label>
      )}
      <Problem className="mt-2">{pasteError && t(pasteError)}</Problem>
      {adding && text.trim() && drafts.length > 0 && !pasteError && (
        <p role="status" className="m-0 mt-2 px-2.5 drawer:px-(--field-x,16px) text-small text-ink-secondary">
          {draft ? t("mcp.paste.foundOne", { name: draft.name, where: where(draft) }) : t("mcp.paste.foundMany", { count: drafts.length, names: drafts.map((each) => each.name).join(", ") })}
        </p>
      )}
      {missing && (
        <div className="mt-3 space-y-3">
          {drafts.map((each, index) => (
            <div key={each.name} className="space-y-3">
              {drafts.length > 1 && (each.urlGap || each.headers.some((row) => row.gap) || each.env.some((row) => row.gap)) && <div className="px-2.5 drawer:px-(--field-x,16px) text-small font-medium text-ink">{each.name}</div>}
              {each.urlGap && (
                <label className="block">
                  <span className={LABEL}>{t("mcp.field.url")}</span>
                  <TextField value={each.url} spellCheck={false} onValueChange={(url) => setDrafts((current) => current.map((other, at) => at === index ? { ...other, url } : other))} className="mt-1" />
                  <span className={MISSING}>{t("mcp.paste.urlMissing")}</span>
                </label>
              )}
              <McpSecretRows kind="header" valuesOf="gaps" rows={each.headers} onChange={(headers) => setDrafts((current) => current.map((other, at) => at === index ? { ...other, headers } : other))} />
              <McpSecretRows kind="env" valuesOf="gaps" rows={each.env} onChange={(env) => setDrafts((current) => current.map((other, at) => at === index ? { ...other, env } : other))} />
            </div>
          ))}
        </div>
      )}
      {(adding || keysOnly) && drafts.length <= 1 && (
        <div className="mt-3 px-1">
          <TextButton size="small" aria-expanded={details} onClick={() => { setDetails(!details); if (!drafts.length) setDrafts([emptyDraft()]); }}>
            <span className="inline-flex items-center gap-1">{details ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {t("mcp.details")}</span>
          </TextButton>
        </div>
      )}
      {details && draft && (
        <div className="mt-3">
          {adding && (
            <SegmentedControl value={draft.transport} onValueChange={(transport) => setDraft((current) => ({ ...current, transport }))} label={t("mcp.field.type")}
              options={[{ value: "remote", label: t("mcp.transport.remote") }, { value: "stdio", label: t("mcp.transport.stdio") }]} />
          )}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>{t("mcp.field.name")}</span>
              <TextField disabled={!adding} value={draft.name} maxLength={32} placeholder="github" className="mt-1"
                onValueChange={(name) => setDraft((current) => ({ ...current, name: name.toLowerCase() }))} />
            </label>
            {draft.transport === "remote" ? (
              <>
                <label className="block">
                  <span className={LABEL}>{t("mcp.field.url")}</span>
                  <TextField autoFocus={!adding} value={draft.url} spellCheck={false} placeholder="https://mcp.example.com/mcp" className="mt-1"
                    onValueChange={(url) => setDraft((current) => ({ ...current, url }))} />
                  {draft.urlGap && <span className={MISSING}>{t("mcp.paste.urlMissing")}</span>}
                </label>
                <label className="block">
                  <span className={LABEL}>{t("mcp.field.type")}</span>
                  <Dropdown look="field" className="mt-1" label={t("mcp.field.type")} value={draft.type} onValueChange={(type) => setDraft((current) => ({ ...current, type }))}
                    options={[{ value: "http", label: t("mcp.type.http") }, { value: "sse", label: t("mcp.type.sse") }]} />
                </label>
                <div className="sm:col-span-2">
                  <div className={cn(LABEL, "mb-1")}>{t("mcp.field.headerRows")}</div>
                  <McpSecretRows kind="header" rows={draft.headers} onChange={(headers) => setDraft((current) => ({ ...current, headers }))} />
                  <span className={NOTE}>{t("mcp.headersHint")}</span>
                </div>
                <div className="sm:col-span-2">
                  <div className="px-2.5 drawer:px-(--field-x,16px) text-small font-medium text-ink">{t("mcp.oauth.title")}</div>
                  <p className="m-0 mt-1 px-2.5 drawer:px-(--field-x,16px) text-small text-ink-secondary">{savedOAuth ? t("mcp.oauth.hintRedirect", { uri: savedOAuth.redirectUri }) : t("mcp.oauth.hint")}</p>
                  <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className={LABEL}>{t("mcp.oauth.clientId")}</span>
                      <TextField value={draft.oauthClientId} spellCheck={false} autoComplete="off" className="mt-1"
                        onValueChange={(oauthClientId) => setDraft((current) => ({ ...current, oauthClientId }))} />
                    </label>
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor={secretId} className={LABEL}>{t("mcp.oauth.clientSecret")}</label>
                        {secretKept && (
                          <TextButton size="small" onClick={() => setDraft((current) => ({ ...current, oauthClientSecret: "", oauthForgetSecret: true }))}>{t("mcp.oauth.removeSecret")}</TextButton>
                        )}
                      </div>
                      <PasswordField id={secretId} value={draft.oauthClientSecret} autoComplete="new-password" showLabel={t("automations.address.revealSecret")} className="mt-1"
                        placeholder={secretKept ? t("mcp.oauth.secretSaved") : t("mcp.oauth.secretOptional")}
                        onValueChange={(oauthClientSecret) => setDraft((current) => ({ ...current, oauthClientSecret }))} />
                    </div>
                    <label className="block sm:col-span-2">
                      <span className={LABEL}>{t("mcp.oauth.scopes")}</span>
                      <TextField value={draft.oauthScopes} placeholder="offline_access api://my-app/mcp.read" spellCheck={false} className="mt-1"
                        onValueChange={(oauthScopes) => setDraft((current) => ({ ...current, oauthScopes }))} />
                    </label>
                  </div>
                </div>
              </>
            ) : (
              <>
                <label className="block">
                  <span className={LABEL}>{t("mcp.field.command")}</span>
                  <TextField autoFocus={!adding} value={draft.command} placeholder="npx" className="mt-1"
                    onValueChange={(command) => setDraft((current) => ({ ...current, command }))} />
                </label>
                <label className="block sm:col-span-2">
                  <span className={LABEL}>{t("mcp.field.args")}</span>
                  <TextArea value={draft.args} placeholder={"-y\n@modelcontextprotocol/server-github"} rows={4} className="mt-1"
                    onValueChange={(args) => setDraft((current) => ({ ...current, args }))} />
                </label>
                <div className="sm:col-span-2">
                  <div className={cn(LABEL, "mb-1")}>{t("mcp.field.envRows")}</div>
                  <McpSecretRows kind="env" rows={draft.env} onChange={(env) => setDraft((current) => ({ ...current, env }))} />
                </div>
              </>
            )}
            <McpResultBudgetField value={draft.resultBudget} onChange={(resultBudget) => setDraft((current) => ({ ...current, resultBudget }))} />
          </div>
        </div>
      )}
      {!keysOnly && choices.length > 0 && (
        <label data-mcp-bots className="mt-4 block sm:w-1/2 sm:pr-2">
          <span className={LABEL}>{t("mcp.field.bots")}</span>
          <Dropdown look="field" className="mt-1" label={t("mcp.field.bots")} value={onlyBot} onValueChange={setOnlyBot}
            options={[{ value: "", label: t("mcp.bots.every") }, ...choices.map((bot) => ({ value: bot.id, label: t("mcp.bots.only", { bot: bot.name }) }))]} />
        </label>
      )}
      <Problem className="mt-3">{error && t(error.key, error.params)}</Problem>
      <div className="mt-4 flex justify-end gap-2 px-2.5">
        <Button onClick={onCancel}>{t("mcp.cancel")}</Button>
        <Button look="primary" busy={saving} disabled={locked || !drafts.length} onClick={submit}>{t(adding ? "mcp.add" : "mcp.save")}</Button>
      </div>
    </div></Rows>
  );
}
