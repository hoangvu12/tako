import { createRoot } from "react-dom/client";
import { BotMenu, botMenu } from "../../apps/web/src/components/organisms/sidebar/SidebarBotMenu";
import { Menu, MenuTrigger, type MenuRow } from "../../apps/web/src/components/molecules/Menu";
import { applySkin, readSkin } from "../../apps/web/src/lib/skins";
import { BotEditorStore, initialState, type Bot } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";

const rawFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes("/api/auth/session")) {
    return Promise.resolve(new Response(JSON.stringify({ kind: "loopback" }), { status: 200, headers: { "content-type": "application/json" } }));
  }
  return rawFetch(input, init);
};

const noop = () => {};
const rows: MenuRow[] = [
  { key: "usage", label: "Usage", onSelect: noop },
  { key: "support", label: "Support", submenu: [
    { key: "help", label: "Help center", onSelect: noop },
    { key: "keys", label: "Keyboard shortcuts", onSelect: noop },
    { key: "feedback", label: "Send feedback", onSelect: noop },
    { key: "export", label: "Save logs", onSelect: noop },
    { key: "about", label: "About", onSelect: noop },
  ] },
  { key: "settings", label: "Settings", onSelect: noop },
  { key: "signout", label: "Sign out", onSelect: noop },
];

const sampleBot: Bot = {
  id: "scout",
  threadId: "scout-main",
  name: "Scout",
  title: "",
  description: "",
  color: "green",
  notifications: true,
  unread: false,
  messages: [],
  modelSelection: { instanceId: "fake", model: "test" },
};

const storeState = {
  ...initialState,
  sections: ["Grok Bot"],
  bots: [sampleBot, { ...sampleBot, id: "other", threadId: "other-main", name: "Other" }],
  selectedId: sampleBot.id,
};

function Preview() {
  return (
    <BotEditorStore value={{ state: storeState, dispatch: noop, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }}>
      <div style={{ position: "fixed", left: 24, bottom: 24 }}>
        <Menu rows={rows} label="Account" side="top" align="start"><MenuTrigger>Account</MenuTrigger></Menu>
      </div>
      <div data-right-popover="" style={{ position: "fixed", right: 24, bottom: 24 }}>
        <Menu rows={rows} label="Right account"><MenuTrigger>Right account</MenuTrigger></Menu>
      </div>
      <button type="button" data-open-bot-menu="" style={{ position: "fixed", left: 320, top: 24 }} onClick={() => void botMenu.open({ payload: sampleBot.id, anchor: { x: 320, y: 64 } })}>Bot menu</button>
      <BotMenu onArchive={noop} onDelete={noop} onRename={noop} onNewSection={noop} />
    </BotEditorStore>
  );
}

applySkin(readSkin());
createRoot(document.getElementById("root")!).render(<Preview />);
