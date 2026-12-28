import { useId, useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useChatApps, useChatAppSaves, useConnectChatApp } from "@/state/server-data/chat-apps";
import type { Bot } from "@/state/store";
import { MESSENGER_LABELS, MESSENGER_PLATFORMS, type MessengerPlatform, type MessengerStatus } from "../../../../../../packages/shared/messengers";
import { Button } from "@/components/atoms/Button";
import { PasswordField } from "@/components/atoms/PasswordField";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { Card } from "@/components/molecules/RowGroup";
import { CopyRow, ItemRow, NavRow, NoteRow, fieldRowCls } from "@/components/molecules/Row";
import { FormDialog } from "@/components/molecules/FormDialog";
import { SheetPane } from "@/components/molecules/SheetPane";
import { useSubPage } from "@/components/molecules/sub-page";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { stateLine } from "@/components/organisms/bot-panel/chat-app-state";
import { NotRefreshed } from "@/components/molecules/LoadFailed";

const MAKE_A_BOT: Record<MessengerPlatform, string> = {
  telegram: "https://t.me/BotFather",
  discord: "https://discord.com/developers/applications",
};
const KEY_EXAMPLE: Record<MessengerPlatform, string> = { telegram: "123456789:AAF…", discord: "MTIzNDU2Nzg5…" };

interface AppProps { bot: Bot; app: MessengerStatus; notRefreshed: ReactNode }

export function ChatAppsModal({ bot, only }: { bot: Bot; only?: MessengerPlatform }) {
  return (
    <SheetPane data-panel-modal="chatApps" title={only ? MESSENGER_LABELS[only] : t("chatApps.title")}>
      <ChatApps bot={bot} only={only} />
    </SheetPane>
  );
}

function ChatApps({ bot, only }: { bot: Bot; only?: MessengerPlatform }) {
  const { at, open } = useSubPage();
  const { value, failed, askAgain } = useChatApps(bot.id);
  const wanted = only ?? at;
  const opened = value?.platforms.find((app) => app.platform === wanted);
  const notRefreshed = value && failed && <NotRefreshed of={{ failed, askAgain }} />;
  if (opened) return <ChatApp key={opened.platform} bot={bot} app={opened} notRefreshed={notRefreshed} />;
  const notLoaded = !value && failed;
  return (
    <Card data-sheet-group="chat-apps" footnote={notRefreshed || t("chatApps.about", { name: bot.name })}>
      {notLoaded && <><NoteRow tone="danger">{t("chatApps.loadFailed")}</NoteRow><NavRow drill={false} title={t("common.tryAgain")} onClick={() => void askAgain()} /></>}
      {!notLoaded && (wanted ? <NoteRow>{t("botPanel.ui.commonChecking")}</NoteRow> : MESSENGER_PLATFORMS.map((platform) => {
        const app = value?.platforms.find((one) => one.platform === platform);
        return <NavRow key={platform} data-sheet-row={platform} title={MESSENGER_LABELS[platform]} value={app && stateLine(app)} disabled={!app} onClick={() => open(platform, MESSENGER_LABELS[platform])} />;
      }))}
    </Card>
  );
}

function ChatApp(props: AppProps) {
  const { app } = props;
  if (app.state !== "not_connected" && app.owner) return <Connected {...props} />;
  if (app.state !== "not_connected" && app.pairCode) return <ToClaim {...props} />;
  return <ToConnect {...props} />;
}

function ToConnect({ bot, app, notRefreshed }: AppProps) {
  const [key, setKey] = useState("");
  const { busy, error, connect } = useConnect(bot, app.platform);
  const telegram = app.platform === "telegram";
  return (
    <>
      <Card label={t("chatApps.makeBot", { app: MESSENGER_LABELS[app.platform] })} action={notRefreshed} data-sheet-group="make-bot">
        <NavRow external title={t(telegram ? "chatApps.telegram.open" : "chatApps.discord.open")} hint={t(telegram ? "chatApps.telegram.openHint" : "chatApps.discord.openHint")}
          onClick={() => void openExternalLink(MAKE_A_BOT[app.platform])} />
        {telegram
          ? <><CopyRow title={t("chatApps.telegram.send")} text="/newbot" /><ItemRow title={t("chatApps.telegram.answer")} hint={t("chatApps.telegram.answerHint")} /></>
          : <ItemRow title={t("chatApps.discord.reset")} hint={t("chatApps.discord.resetHint")} />}
      </Card>
      <Card label={t(telegram ? "chatApps.telegram.paste" : "chatApps.discord.paste")} data-sheet-group="key" footnote={t(telegram ? "chatApps.telegram.keyHint" : "chatApps.discord.keyHint")}>
        <form className={cn(fieldRowCls, "flex-row items-center")} onSubmit={(event) => { event.preventDefault(); if (key.trim() && !busy) void connect(key); }}>
          <KeyField app={app.platform} value={key} onChange={setKey} />
          <Button type="submit" busy={busy} busyLabel={t("placeSetup.connecting")} disabled={!key.trim()}>{t("placeSetup.connect")}</Button>
        </form>
        {error && <NoteRow tone="danger">{error}</NoteRow>}
      </Card>
    </>
  );
}

function ToClaim({ bot, app, notRefreshed }: AppProps) {
  const { handle = "", openUrl, pairUrl, pairCode = "" } = app;
  return (
    <>
      <Card label={t("chatApps.claim")} action={notRefreshed} data-sheet-group="claim" footnote={t("chatApps.claimHint")}>
        {pairUrl
          ? <NavRow external title={t("chatApps.telegram.start", { handle })} hint={t("chatApps.telegram.startHint")} onClick={() => void openExternalLink(pairUrl)} />
          : openUrl && <NavRow external title={t("chatApps.discord.add", { handle })} hint={t("chatApps.discord.addHint")} onClick={() => void openExternalLink(openUrl)} />}
        <CopyRow title={t(pairUrl ? "chatApps.telegram.code" : "chatApps.discord.code", { handle })} text={pairCode} />
        {app.error ? <NoteRow tone="danger">{app.error}</NoteRow> : <NoteRow>{t("chatApps.waitingForYou")}</NoteRow>}
      </Card>
      <Rare bot={bot} app={app} />
    </>
  );
}

function Connected({ bot, app, notRefreshed }: AppProps) {
  const { openUrl } = app;
  return (
    <>
      <Card data-sheet-group="account">
        <ItemRow title={t("chatApps.account")} value={app.handle} />
        <ItemRow title={t("chatApps.owner")} hint={t("chatApps.ownerHint")} value={app.owner?.name ?? t("chat.you")} />
        {openUrl && <NavRow external title={t(app.platform === "telegram" ? "chatApps.telegram.openChat" : "chatApps.discord.addServer")} onClick={() => void openExternalLink(openUrl)} />}
        {app.error && <NoteRow tone="danger">{app.error}</NoteRow>}
      </Card>
      <Groups key={app.handle} bot={bot} app={app} notRefreshed={notRefreshed} />
      <Rare bot={bot} app={app} />
    </>
  );
}

const groupsOf = (app: MessengerStatus) => [...app.waiting, ...app.groups].map(({ id, name }) => ({ id, name: name ?? id }));

function Groups({ bot, app, notRefreshed }: AppProps) {
  const [listed, setListed] = useState(() => groupsOf(app));
  const saves = useChatAppSaves(bot.id, app.platform);
  const added = groupsOf(app).filter((group) => !listed.some((one) => one.id === group.id));
  if (added.length > 0) setListed([...listed, ...added]);
  const telegram = app.platform === "telegram";
  const labels = [t("chatApps.letIn"), t("chatApps.remove"), t("chatApps.removed")];
  return (
    <Card label={t(telegram ? "chatApps.groups" : "chatApps.channels")} action={notRefreshed} data-sheet-group="groups" footnote={t("chatApps.groupsHint", { name: bot.name })}>
      {listed.length === 0 && <NoteRow>{t(telegram ? "chatApps.telegram.noGroups" : "chatApps.discord.noGroups", { handle: app.handle ?? bot.name })}</NoteRow>}
      {listed.map(({ id, name }) => {
        const inside = app.groups.some((one) => one.id === id), waiting = !inside && app.waiting.some((one) => one.id === id);
        const label = inside ? t("chatApps.remove") : waiting ? t("chatApps.letIn") : t("chatApps.removed");
        const failed = saves.failed(id);
        return (
          <ItemRow key={id} data-sheet-row={`group:${id}`} title={name} hint={failed && <span role="alert" className="text-danger">{failed}</span>} value={waiting ? t("chatApps.waiting") : undefined}>
            <Button size="row" aria-label={`${label}: ${name}`} busy={saves.busy(id)} disabled={!(inside || waiting)}
              onClick={() => void (inside ? saves.removeGroup(id) : saves.letIn(id))}><SteadyLabel words={labels}>{label}</SteadyLabel></Button>
          </ItemRow>
        );
      })}
    </Card>
  );
}

function Rare({ bot, app }: Pick<AppProps, "bot" | "app">) {
  const ask = useAskOnBotDevice();
  const [typing, setTyping] = useState(false);
  const saves = useChatAppSaves(bot.id, app.platform);
  const busy = saves.busy(), error = saves.failed();
  const label = MESSENGER_LABELS[app.platform];
  const disconnect = async () => {
    const yes = await ask({ title: t("chatApps.disconnectAsk", { app: label }), body: t("chatApps.disconnectBody", { name: bot.name, app: label }), confirmLabel: t("chatApps.disconnectYes", { app: label }), tone: "danger" });
    if (yes) await saves.disconnect();
  };
  return (
    <Card data-sheet-group="rare">
      <NavRow drill={false} data-sheet-row="new-key" title={t("chatApps.newKey")} disabled={busy} onClick={() => setTyping(true)} />
      <NavRow drill={false} data-sheet-row="disconnect" title={t("chatApps.disconnect")} hint={error && <span role="alert" className="text-danger">{error}</span>} disabled={busy} onClick={() => void disconnect()} />
      <WindowPresence>{typing && <NewKeyDialog key="new-key" bot={bot} app={app.platform} onClose={() => setTyping(false)} />}</WindowPresence>
    </Card>
  );
}

function NewKeyDialog({ bot, app, onClose }: { bot: Bot; app: MessengerPlatform; onClose: () => void }) {
  const [key, setKey] = useState("");
  const { busy, error, connect } = useConnect(bot, app);
  return (
    <FormDialog title={t("chatApps.newKey")} saveLabel={t("placeSetup.connect")} canSave={Boolean(key.trim())} busy={busy} error={error} onClose={onClose}
      onSave={async () => { if (await connect(key)) onClose(); }}>
      <KeyField labelled app={app} value={key} onChange={setKey} />
    </FormDialog>
  );
}

function useConnect(bot: Bot, app: MessengerPlatform) {
  const connectWith = useConnectChatApp(bot.id, app);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async (key: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await connectWith(key);
      return true;
    } catch (cause) {
      setError(friendlyError(cause, t("chatApps.changeFailed")));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, connect };
}

function KeyField({ app, value, onChange, labelled = false }: { app: MessengerPlatform; value: string; onChange: (value: string) => void; labelled?: boolean }) {
  const id = useId();
  const field = (
    <PasswordField id={id} data-autofocus={labelled ? "" : undefined} autoComplete="off" showLabel={t("keys.row.show")} aria-label={labelled ? undefined : t("chatApps.key")} placeholder={KEY_EXAMPLE[app]}
      value={value} onValueChange={onChange} className={labelled ? undefined : "flex-1"} />
  );
  if (!labelled) return field;
  return <div className="flex flex-col gap-1"><label htmlFor={id} className={fieldLabelCls}>{t("chatApps.key")}</label>{field}</div>;
}
