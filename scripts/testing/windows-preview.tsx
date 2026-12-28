import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnimatePresence } from "motion/react";
import { Button } from "../../apps/web/src/components/atoms/Button";
import { ConfirmDialog } from "../../apps/web/src/components/molecules/ConfirmDialog";
import { Dropdown } from "../../apps/web/src/components/molecules/Dropdown";
import { FormDialog } from "../../apps/web/src/components/molecules/FormDialog";
import { Menu, MenuTrigger } from "../../apps/web/src/components/molecules/Menu";
import { Popover } from "../../apps/web/src/components/molecules/Popover";
import { say, Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { DesktopContext } from "../../apps/web/src/components/organisms/app-frame/DesktopCapabilities";
import { WindowCaptionButtons } from "../../apps/web/src/components/organisms/app-frame/WindowCaptionButtons";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { applySkin, readSkin } from "../../apps/web/src/lib/skins";
import { Sheet } from "../../apps/web/src/mobile/Sheet";
import "../../apps/web/src/styles.css";

const pressed: string[] = [];
Object.assign(window, { pressed });
const press = (name: string) => () => { pressed.push(name); };

const capabilities: DesktopCapabilities = { ...initialDesktopCapabilities(), windowChrome: "win-caption" };
const windowControls = { state: async () => ({ maximized: false }), onMaximizedChanged: () => () => {}, minimize: press("minimize app"), toggleMaximize: press("maximize app"), close: press("close app") };
Object.assign(window, { takoDesktop: { windowControls } });

function Choices() {
  const [region, setRegion] = useState("eu");
  const [helps, setHelps] = useState(false);
  const [asks, setAsks] = useState(false);
  const help = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Dropdown label="Region" value={region} onValueChange={setRegion} options={[{ value: "eu", label: "Europe" }, { value: "us", label: "America" }]} />
      <Menu label="Place actions" rows={[{ key: "copy", label: "Copy name", onSelect: press("copy") }]}>
        <MenuTrigger render={<Button data-menu="">Actions</Button>} />
      </Menu>
      <Button ref={help} data-help="" onClick={() => setHelps(true)}>Help</Button>
      <Popover open={helps} onClose={() => setHelps(false)} anchor={help} label="About regions">Bots run there.</Popover>
      <Button data-delete="" onClick={() => setAsks(true)}>Delete</Button>
      <ConfirmDialog open={asks} title="Delete Office?" body="Its bots stop." confirmLabel="Delete it" onCancel={() => setAsks(false)} onConfirm={() => { press("delete")(); setAsks(false); }} />
    </>
  );
}

function Place({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("Office");
  return (
    <FormDialog title="Edit place" onSave={press("save")} onClose={onClose} data-place="">
      <input autoFocus aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} className="h-9 rounded-lg bg-fill px-3" />
      <Choices />
      <Button data-say="" onClick={() => say("Link copied", { action: { label: "Open", onPress: press("toast") } })}>Copy link</Button>
    </FormDialog>
  );
}

function Preview() {
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState(false);
  const [phoneSheet, setPhoneSheet] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.ctrlKey && event.key === "n") setNames(true); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <DesktopContext value={{ capabilities, ready: true }}>
      <WindowCaptionButtons />
      <div style={{ position: "fixed", left: 24, top: 24, display: "flex", gap: 8 }}>
        <Button data-open="" onClick={() => { press("open")(); setOpen(true); }}>Edit</Button>
        <Button data-under="" onClick={press("under")}>Under</Button>
      </div>
      <Button data-open-sheet="" onClick={() => setPhoneSheet(true)} className="fixed left-6 top-20">Regions</Button>
      <AnimatePresence>{open && <Place key="place" onClose={() => setOpen(false)} />}</AnimatePresence>
      <AnimatePresence>{names && (
        <FormDialog key="names" title="New place" onSave={press("create")} onClose={() => setNames(false)} data-new-place="">
          <input autoFocus aria-label="New name" className="h-9 rounded-lg bg-fill px-3" />
        </FormDialog>
      )}</AnimatePresence>
      <Sheet open={phoneSheet} onClose={() => setPhoneSheet(false)} title="Regions"><Choices /></Sheet>
      <Toasts />
    </DesktopContext>
  );
}

applySkin(readSkin());
createRoot(document.getElementById("root")!).render(<Preview />);
