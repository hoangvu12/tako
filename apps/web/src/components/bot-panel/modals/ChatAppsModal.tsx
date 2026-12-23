import { useState } from "react";
import { AnimatePresence } from "motion/react";

import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { MESSENGER_LABELS, type MessengerPlatform, type MessengerStatus } from "../../../../../../packages/shared/messengers";
import { useAskOnBotDevice } from "../../AskConfirm";
import { Card, CopyRow, FormDialog, FormField, ItemRow, NavRow, NoteRow, pillCls, rowCls, SheetPane, useSubPage } from "../../ListRows";
import { textFieldCls } from "../../ui/GrokDialog";
import { useChatApps, type ChatAppChange } from "../use-chat-apps";

const READ_EVERY_MS = 2_500;

const MAKE_A_BOT: Record<MessengerPlatform, string> = {
  telegram: "https://t.me/BotFather",
  discord: "https://discord.com/developers/applications",
};
const KEY_EXAMPLE: Record<MessengerPlatform, string> = { telegram: "123456789:AAF…", discord: "MTIzNDU2Nzg5…" };

type Change = (what: ChatAppChange) => Promise<string | null>;
interface AppProps { bot: Bot; app: MessengerStatus; change: Change }

function stateLine(app: MessengerStatus): string {
  if (app.state === "not_connected") return t("chatApps.notConnected");
  if (app.state === "error") return t("chatApps.notWorking");
  if (!app.owner) return t("chatApps.notFinished");
  return app.waiting.length > 0 ? t("chatApps.groupsWaiting", { count: app.waiting.length }) : app.handle ?? "";
}

export function ChatAppsModal({ bot }: { bot: Bot }) {
  return (
    <SheetPane data-panel-modal="chatApps" title={t("chatApps.title")}>
      <ChatApps bot={bot} />
    </SheetPane>
  );
}

function ChatApps({ bot }: { bot: Bot }) {
  const { at, open } = useSubPage();
  const { apps, failed, load, change } = useChatApps(bot, READ_EVERY_MS);
  const opened = apps?.find((app) => app.platform === at);
  if (opened) return <ChatApp key={opened.platform} bot={bot} app={opened} change={(what) => change(opened.platform, what)} />;
  return (
    <Card data-sheet-group="chat-apps" footnote={t("chatApps.about", { name: bot.name })}>
      {apps?.map((app) => (
        <NavRow key={app.platform} data-sheet-row={app.platform} title={MESSENGER_LABELS[app.platform]} value={stateLine(app)}
          onClick={() => open(app.platform, MESSENGER_LABELS[app.platform])} />
      ))}
      {!apps && (failed
        ? <><NoteRow tone="danger">{failed}</NoteRow><NavRow drill={false} title={t("common.tryAgain")} onClick={() => void load()} /></>
        : <NoteRow>{t("botPanel.ui.commonChecking")}</NoteRow>)}
    </Card>
  );
}

function ChatApp(props: AppProps) {
  const { app } = props;
  if (app.state !== "not_connected" && app.owner) return <Connected {...props} />;
  if (app.state !== "not_connected" && app.pairCode) return <ToClaim {...props} />;
  return <ToConnect {...props} />;
}

function ToConnect({ app, change }: AppProps) {
  const [key, setKey] = useState("");
  const { busy, error, run } = useChange(change);
  const telegram = app.platform === "telegram";
  return (
    <>
      <Card label={t("chatApps.makeBot", { app: MESSENGER_LABELS[app.platform] })} data-sheet-group="make-bot">
        <NavRow external title={t(telegram ? "chatApps.telegram.open" : "chatApps.discord.open")} hint={t(telegram ? "chatApps.telegram.openHint" : "chatApps.discord.openHint")}
          onClick={() => void openExternalLink(MAKE_A_BOT[app.platform])} />
        {telegram
          ? <><CopyRow title={t("chatApps.telegram.send")} text="/newbot" /><ItemRow title={t("chatApps.telegram.answer")} hint={t("chatApps.telegram.answerHint")} /></>
          : <ItemRow title={t("chatApps.discord.reset")} hint={t("chatApps.discord.resetHint")} />}
      </Card>
      <Card label={t(telegram ? "chatApps.telegram.paste" : "chatApps.discord.paste")} data-sheet-group="key" footnote={t(telegram ? "chatApps.telegram.keyHint" : "chatApps.discord.keyHint")}>
        <div className={rowCls}>
          <form className="contents" onSubmit={(event) => { event.preventDefault(); if (key.trim() && !busy) void run({ connect: key }); }}>
            <KeyField app={app.platform} value={key} onChange={setKey} />
            <SteadyButton type="submit" label={busy ? t("placeSetup.connecting") : t("placeSetup.connect")} labels={[t("placeSetup.connect"), t("placeSetup.connecting")]} disabled={busy || !key.trim()} />
          </form>
        </div>
        {error && <NoteRow tone="danger">{error}</NoteRow>}
      </Card>
    </>
  );
}

function ToClaim({ bot, app, change }: AppProps) {
  const { handle = "", openUrl, pairUrl, pairCode = "" } = app;
  return (
    <>
      <Card label={t("chatApps.claim")} data-sheet-group="claim" footnote={t("chatApps.claimHint")}>
        {pairUrl
          ? <NavRow external title={t("chatApps.telegram.start", { handle })} hint={t("chatApps.telegram.startHint")} onClick={() => void openExternalLink(pairUrl)} />
          : openUrl && <NavRow external title={t("chatApps.discord.add", { handle })} hint={t("chatApps.discord.addHint")} onClick={() => void openExternalLink(openUrl)} />}
        <CopyRow title={t(pairUrl ? "chatApps.telegram.code" : "chatApps.discord.code", { handle })} text={pairCode} />
        <NoteRow>{t("chatApps.waitingForYou")}</NoteRow>
        {app.error && <NoteRow tone="danger">{app.error}</NoteRow>}
      </Card>
      <Rare bot={bot} app={app} change={change} />
    </>
  );
}

function Connected({ bot, app, change }: AppProps) {
  const { openUrl } = app;
  return (
    <>
      <Card data-sheet-group="account">
        {app.error && <NoteRow tone="danger">{app.error}</NoteRow>}
        <ItemRow title={t("chatApps.account")} value={app.handle} />
        <ItemRow title={t("chatApps.owner")} hint={t("chatApps.ownerHint")} value={app.owner?.name ?? t("chat.you")} />
        {openUrl && <NavRow external title={t(app.platform === "telegram" ? "chatApps.telegram.openChat" : "chatApps.discord.addServer")} onClick={() => void openExternalLink(openUrl)} />}
      </Card>
      <Groups key={app.handle} bot={bot} app={app} change={change} />
      <Rare bot={bot} app={app} change={change} />
    </>
  );
}

const groupsOf = (app: MessengerStatus) => [...app.waiting, ...app.groups].map(({ id, name }) => ({ id, name: name ?? id }));

function Groups({ bot, app, change }: AppProps) {
  const [listed, setListed] = useState(() => groupsOf(app));
  const { busy, error, run } = useChange(change);
  const added = groupsOf(app).filter((group) => !listed.some((one) => one.id === group.id));
  if (added.length > 0) setListed([...listed, ...added]);
  const telegram = app.platform === "telegram";
  const labels = [t("chatApps.letIn"), t("chatApps.remove"), t("chatApps.removed")];
  return (
    <Card label={t(telegram ? "chatApps.groups" : "chatApps.channels")} data-sheet-group="groups" footnote={t("chatApps.groupsHint", { name: bot.name })}>
      {listed.length === 0 && <NoteRow>{t(telegram ? "chatApps.telegram.noGroups" : "chatApps.discord.noGroups", { handle: app.handle ?? bot.name })}</NoteRow>}
      {listed.map(({ id, name }) => {
        const inside = app.groups.some((one) => one.id === id), waiting = !inside && app.waiting.some((one) => one.id === id);
        const label = inside ? t("chatApps.remove") : waiting ? t("chatApps.letIn") : t("chatApps.removed");
        return (
          <ItemRow key={id} data-sheet-row={`group:${id}`} title={name} value={waiting ? t("chatApps.waiting") : undefined}>
            <SteadyButton label={label} labels={labels} aria-label={`${label}: ${name}`} disabled={busy || !(inside || waiting)}
              onClick={() => void run(inside ? { remove: id } : { letIn: id })} />
          </ItemRow>
        );
      })}
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </Card>
  );
}

function Rare({ bot, app, change }: AppProps) {
  const ask = useAskOnBotDevice();
  const [typing, setTyping] = useState(false);
  const { busy, error, run } = useChange(change);
  const label = MESSENGER_LABELS[app.platform];
  const disconnect = async () => {
    const yes = await ask({ title: t("chatApps.disconnectAsk", { app: label }), body: t("chatApps.disconnectBody", { name: bot.name, app: label }), confirmLabel: t("chatApps.disconnectYes", { app: label }), tone: "danger" });
    if (yes) await run("disconnect");
  };
  return (
    <Card data-sheet-group="rare">
      <NavRow drill={false} data-sheet-row="new-key" title={t("chatApps.newKey")} disabled={busy} onClick={() => setTyping(true)} />
      <NavRow drill={false} data-sheet-row="disconnect" title={t("chatApps.disconnect")} disabled={busy} onClick={() => void disconnect()} />
      {error && <NoteRow tone="danger">{error}</NoteRow>}
      <AnimatePresence>{typing && <NewKeyDialog key="new-key" app={app.platform} change={change} onClose={() => setTyping(false)} />}</AnimatePresence>
    </Card>
  );
}

function NewKeyDialog({ app, change, onClose }: { app: MessengerPlatform; change: Change; onClose: () => void }) {
  const [key, setKey] = useState("");
  const { busy, error, run } = useChange(change);
  return (
    <FormDialog title={t("chatApps.newKey")} saveLabel={t("placeSetup.connect")} canSave={Boolean(key.trim())} busy={busy} error={error} onClose={onClose}
      onSave={async () => { if (await run({ connect: key }) === null) onClose(); }}>
      <FormField label={t("chatApps.key")}><KeyField data-autofocus app={app} value={key} onChange={setKey} /></FormField>
    </FormDialog>
  );
}

function useChange(change: Change) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run: Change = async (what) => {
    setBusy(true);
    setError(null);
    const failed = await change(what);
    setError(failed);
    setBusy(false);
    return failed;
  };
  return { busy, error, run };
}

function KeyField({ app, value, onChange, ...rest }: { app: MessengerPlatform; value: string; onChange: (value: string) => void; "data-autofocus"?: boolean }) {
  return (
    <input {...rest} type="password" autoComplete="off" spellCheck={false} aria-label={t("chatApps.key")} placeholder={KEY_EXAMPLE[app]}
      value={value} onChange={(event) => onChange(event.target.value)} className={textFieldCls} />
  );
}

function SteadyButton({ label, labels, type = "button", ...rest }: {
  label: string;
  labels: readonly string[];
  type?: "button" | "submit";
  disabled?: boolean;
  onClick?: () => void;
  "aria-label"?: string;
}) {
  return (
    <button {...rest} type={type} className={pillCls}>
      <span className="grid text-center">
        {labels.map((one) => <span key={one} className={cn("col-start-1 row-start-1", one !== label && "invisible")}>{one}</span>)}
      </span>
    </button>
  );
}
