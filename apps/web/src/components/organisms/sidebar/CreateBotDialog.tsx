import { useEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from "react";
import { TAKO_BODY_IDS, TAKO_LOOK_IDS, type TakoBodyId, type TakoLookId } from "../../../../../../packages/shared/tako-looks";
import { takeImportName } from "../../../../../../packages/shared/import-name";
import { TAKO_COLOR_LABEL, PICKER_COLORS, colorSwatch, type TakoColor } from "@/lib/mascot";
import { useStore } from "@/state/store";
import { useBotDefaults } from "@/state/server-data/bot-defaults";
import { CREATE_BOT_EVENT, openCreateBot, takeCreateBotSection } from "@/lib/create-bot-request";
import { t } from "@/lib/i18n";
import { TakoAvatar, type TakoAvatarHandle } from "@/components/atoms/Avatar";
import { focusComposerWhenShown } from "@/components/organisms/message-cards/AskCard";
import { BareField } from "@/components/atoms/BareField";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { hoverGaze } from "@/components/atoms/tako/mascot-engine";
import { BodyGrid, LookGrid } from "@/components/organisms/bot-panel/LookGrid";
import { NewBotDevice } from "@/components/organisms/computers/DeviceMenu";
import { SIMPLE_CARD, SettingsGroup, SettingsLook } from "@/components/molecules/SettingsPrimitives";
import { Dialog } from "@/components/molecules/Dialog";
import { WindowPresence } from "@/components/molecules/Window";

export { openCreateBot };

const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

function useOpenRequests(onOpen: () => void) {
  const latest = useRef(onOpen);
  latest.current = onOpen;
  useEffect(() => {
    const open = () => latest.current();
    window.addEventListener(CREATE_BOT_EVENT, open);
    return () => window.removeEventListener(CREATE_BOT_EVENT, open);
  }, []);
}

export function CreateBotDialog() {
  const [session, setSession] = useState<{ key: number; section?: string } | null>(null);
  useOpenRequests(() => { const section = takeCreateBotSection(); setSession((open) => open ?? { key: Date.now(), section }); });
  return <WindowPresence>{session && <CreateBotForm key={session.key} section={session.section} onClose={() => setSession(null)} />}</WindowPresence>;
}

function CreateBotForm({ section, onClose }: { section?: string; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");

  const [lookId, setLookId] = useState<TakoLookId>(() => pick(TAKO_LOOK_IDS));
  const [bodyId, setBodyId] = useState<TakoBodyId>(() => pick(TAKO_BODY_IDS));
  const [color, setColor] = useState<TakoColor>(() => pick(PICKER_COLORS));
  const [device, setDevice] = useState<string>();
  const mascot = useRef<TakoAvatarHandle>(null);
  const preview = useRef<HTMLSpanElement>(null);
  const [gaze, setGaze] = useState<{ x: number; y: number }>(FACING);
  const pending = state.botCreationPending === true;
  const [creating, setCreating] = useState(false);
  const sameName = creating ? undefined : state.bots.find((bot) => bot.name.trim().toLowerCase() === name.trim().toLowerCase() && name.trim())?.name;
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const { value: defaults, isNewest } = useBotDefaults();
  const canCreate = name.trim().length > 0 && !pending && !creating;
  useEffect(() => {
    if (pending) started.current = true;
    // settled with neither answer: a plan's bot limit refused it and its popup took over
    else if (creating && started.current) onClose();
  }, [pending, creating, onClose]);

  const lookAt = (target: HTMLElement) => {
    const mark = preview.current?.getBoundingClientRect();
    if (!mark) return;
    const tile = target.getBoundingClientRect();
    setGaze(hoverGaze(mark, tile.left + tile.width / 2, tile.top + tile.height / 2));
  };
  const watch = {
    onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => lookAt(event.currentTarget),
    onFocus: (event: ReactFocusEvent<HTMLElement>) => { if (event.currentTarget.matches(":focus-visible")) lookAt(event.currentTarget); },
  };
  const rest = () => setGaze(FACING);
  const pickLook = (id: TakoLookId) => { if (id !== lookId) { setLookId(id); mascot.current?.react?.("hop"); } };
  const pickBody = (id: TakoBodyId) => { if (id !== bodyId) { setBodyId(id); mascot.current?.react?.("hop"); } };
  const pickColor = (next: TakoColor) => { if (next !== color) { setColor(next); mascot.current?.react?.("wiggle"); } };
  const rename = (next: string) => {
    if (!name.trim() && next.trim()) mascot.current?.react?.("greet");
    setName(next);
  };

  const create = () => {
    if (!canCreate) return;
    started.current = false;
    setError(null);
    setCreating(true);
    dispatch({ type: "newBot", section, device, choices: { name: name.trim(), color, look: lookId, body: bodyId },
      ...(defaults && isNewest && !device ? { defaults } : {}),
      onCreated: () => { onClose(); focusComposerWhenShown(); }, onError: (message) => { setCreating(false); setError(message); } });
  };

  return (
    <Dialog
      data-create-bot-dialog=""
      title={t("createBot.title")}
      dismissible={!creating}
      onClose={onClose}
      alwaysOnFooter={<Button className="drawer:hidden" disabled={creating} onClick={onClose}>{t("common.cancel")}</Button>}
      footer={<Button look="primary" disabled={!name.trim() || pending} busy={creating} busyLabel={t("createBot.creating")} onClick={create}>{t("createBot.create")}</Button>}
    >
      <SettingsLook>
        <span ref={preview} className="flex self-center pt-9" data-create-bot-preview>
          <TakoAvatar ref={mascot} look={lookId} body={bodyId} color={color} size={88} gaze={gaze} />
        </span>
        <div className={SIMPLE_CARD}>
          <BareField
            autoFocus
            aria-label={t("botPanel.nameField")}
            placeholder={t("createBot.namePlaceholder")}
            value={name}
            maxLength={80}
            onValueChange={rename}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); create(); } }}
            className="h-[34px] w-full px-2 text-label"
          />
        </div>
        {sameName && <p role="status" data-create-bot-same-name className="-mt-3 mb-0 px-3 text-[12px] leading-4 text-ink-secondary">{t("createBot.sameName", { name: sameName, next: takeImportName(name, new Set(state.bots.map((bot) => bot.name.toLowerCase())), 80) })}</p>}
        <SettingsGroup label={t("botPanel.avatar.colour")}>
          <div className={SIMPLE_CARD}>
            <div role="group" aria-label={t("botPanel.avatar.colors")} className="flex max-w-[232px] flex-wrap items-center justify-center gap-2 self-center py-2" onPointerLeave={rest} onBlur={rest}>
              {PICKER_COLORS.map((swatch) => (
                <Pressable
                  key={swatch}
                  aria-label={t("botPanel.avatar.colorNamed", { color: t(TAKO_COLOR_LABEL[swatch]) })}
                  aria-pressed={swatch === color}
                  onClick={() => pickColor(swatch)}
                  {...watch}
                  className="flex size-8 items-center justify-center rounded-full"
                >
                  <span
                    className="block size-6 rounded-[50%]"
                    style={{ background: colorSwatch(swatch), boxShadow: swatch === color ? "0 0 0 3px var(--color-composer), 0 0 0 4px color-mix(in srgb, var(--color-ink) 24%, transparent)" : undefined }}
                  />
                </Pressable>
              ))}
            </div>
          </div>
        </SettingsGroup>
        <SettingsGroup label={t("botPanel.avatar.body")}>
          <div className={SIMPLE_CARD}>
            <BodyGrid color={color} selected={bodyId} onPick={pickBody} onPointerLeave={rest} onBlur={rest} {...watch} />
          </div>
        </SettingsGroup>
        <SettingsGroup label={t("botPanel.avatar.item")}>
          <div className={SIMPLE_CARD}>
            <LookGrid color={color} selected={lookId} onPick={pickLook} onPointerLeave={rest} onBlur={rest} {...watch} />
          </div>
        </SettingsGroup>
        <NewBotDevice device={device} disabled={creating} onChange={setDevice} />
        {error && <p role="alert" data-create-bot-error="" className="sticky -bottom-2 z-1 m-0 -mb-2 bg-app pb-2 pt-1 text-[13px] leading-[18px] text-danger drawer:bg-(--window-page)">{error}</p>}
      </SettingsLook>
    </Dialog>
  );
}

const FACING = { x: 0, y: 0 } as const;
