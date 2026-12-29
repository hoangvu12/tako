import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AnimatePresence } from "motion/react";
import { Badge } from "../../apps/web/src/components/atoms/Badge";
import { BareField, BareTextArea } from "../../apps/web/src/components/atoms/BareField";
import { Button, ButtonLink, ButtonMark, MenuArrow, type ButtonLook } from "../../apps/web/src/components/atoms/Button";
import { Checkbox, CheckboxMark, CheckboxRow } from "../../apps/web/src/components/atoms/Checkbox";
import { ChoiceLabel } from "../../apps/web/src/components/atoms/ChoiceLabel";
import { DateField } from "../../apps/web/src/components/molecules/DateField";
import { IconButton, IconLink, type IconButtonLook } from "../../apps/web/src/components/atoms/IconButton";
import { CopyButton, CopyIconButton } from "../../apps/web/src/components/molecules/CopyButton";
import { Kbd } from "../../apps/web/src/components/atoms/Kbd";
import { Meter } from "../../apps/web/src/components/atoms/Meter";
import { NumberField } from "../../apps/web/src/components/molecules/NumberField";
import { PasswordField } from "../../apps/web/src/components/atoms/PasswordField";
import { PickerPill } from "../../apps/web/src/components/atoms/PickerPill";
import { Pressable } from "../../apps/web/src/components/atoms/Pressable";
import { Progress } from "../../apps/web/src/components/atoms/Progress";
import { Radio, RadioGroup, RadioMark, RadioRow } from "../../apps/web/src/components/atoms/Radio";
import { SegmentedControl } from "../../apps/web/src/components/atoms/SegmentedControl";
import { Separator } from "../../apps/web/src/components/atoms/Separator";
import { BareSlider, Slider } from "../../apps/web/src/components/atoms/Slider";
import { Spinner } from "../../apps/web/src/components/atoms/Spinner";
import { StatusDot } from "../../apps/web/src/components/atoms/StatusDot";
import { Switch } from "../../apps/web/src/components/atoms/Switch";
import { BareTab, BareTabList, TabList, TabPanel, Tabs } from "../../apps/web/src/components/atoms/Tabs";
import { TextArea } from "../../apps/web/src/components/atoms/TextArea";
import { TextButton, TextLink } from "../../apps/web/src/components/atoms/TextButton";
import { TextField } from "../../apps/web/src/components/atoms/TextField";
import { ConfirmDialog } from "../../apps/web/src/components/molecules/ConfirmDialog";
import { Dialog } from "../../apps/web/src/components/molecules/Dialog";
import { RichTable } from "../../apps/web/src/components/molecules/RichTable";
import { Dropdown, type DropdownOption } from "../../apps/web/src/components/molecules/Dropdown";
import { FormDialog } from "../../apps/web/src/components/molecules/FormDialog";
import { FoldingList, FoldingRow } from "../../apps/web/src/components/molecules/FoldingList";
import { Menu, MenuContextTrigger, menuGroups, MenuTrigger } from "../../apps/web/src/components/molecules/Menu";
import { Notice } from "../../apps/web/src/components/molecules/Notice";
import { Popover } from "../../apps/web/src/components/molecules/Popover";
import { SearchList, SearchListBar, SearchListDenseRow, SearchListField, SearchListGroup, SearchListGroups, SearchListKeys, SearchListRow, SearchListRows } from "../../apps/web/src/components/molecules/SearchList";
import { TimePicker } from "../../apps/web/src/components/molecules/TimePicker";
import { TitleTooltips } from "../../apps/web/src/components/molecules/TitleTooltips";
import { say, sayWithUndo, Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { WeekdayPicker } from "../../apps/web/src/components/molecules/WeekdayPicker";
import { ArrowDown, ArrowUp, Copy, Download, Plus, Search, Settings, Trash2, X } from "../../apps/web/src/icons";
import { botButtonStyle } from "../../apps/web/src/lib/bot-button";
import { cn } from "../../apps/web/src/lib/cn";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { applySkin, SKINS } from "../../apps/web/src/lib/skins";
import { HelpersOfAPage, PicturesAndIcons } from "./design-system-pictures";
import { EmptyAndFailed, Pages, RowsAndCards } from "./design-system-rows";
import { FieldCell, FINGER, Group, Line, type Column } from "./design-system-page";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/mobile/css/touch-targets.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setLocale("en");
applySkin(SKINS.find((one) => one.id === new URLSearchParams(location.search).get("skin"))?.id ?? "grok");

const withoutHoverForAFinger = (columns: Column[]) => columns.filter((column) => !FINGER || column.forced !== "hover");

const PRESS_COLUMNS = withoutHoverForAFinger([
  { caption: "Rest" }, { caption: "Hover", forced: "hover" }, { caption: "Pressed", forced: "active" },
  { caption: "Keyboard", forced: "focus" }, { caption: "Off", off: true }, { caption: "Busy", busy: true },
]);
const CHOICE_COLUMNS = withoutHoverForAFinger([
  { caption: "No" }, { caption: "Yes", chosen: true }, { caption: "Hover", chosen: true, forced: "hover" },
  { caption: "Keyboard", chosen: true, forced: "focus" }, { caption: "Off, no", off: true }, { caption: "Off, yes", off: true, chosen: true },
]);

function StateLine({ name, columns, children }: { name: string; columns: Column[]; children: (column: Column) => ReactNode }) {
  return (
    <Line name={name} className="grid grid-cols-3 gap-x-0 gap-y-3 md:grid-cols-6">
      {columns.map((column) => (
        <div key={column.caption} data-forced={column.forced} className="flex min-w-0 flex-col items-start gap-1">
          {children(column)}
          <span className="text-note text-ink-tertiary md:hidden">{column.caption}</span>
        </div>
      ))}
    </Line>
  );
}

const BUTTONS: { look: ButtonLook; name: string; words: string }[] = [
  { look: "primary", name: "Primary", words: "Save" },
  { look: "secondary", name: "Secondary", words: "Try again" },
  { look: "quiet", name: "Quiet", words: "Not now" },
  { look: "danger", name: "Danger", words: "Delete" },
];
const ICON_BUTTONS: { look: IconButtonLook; name: string; label: string; icon: ReactNode }[] = [
  { look: "quiet", name: "Quiet", label: "Copy", icon: <Copy size={16} /> },
  { look: "filled", name: "Filled", label: "Add", icon: <Plus size={16} /> },
  { look: "muted", name: "Muted", label: "Attach files", icon: <Plus size={16} /> },
  { look: "floating", name: "Floating", label: "Settings", icon: <Settings size={16} /> },
  { look: "primary", name: "Primary", label: "Add a bot", icon: <Plus size={16} /> },
  { look: "bot", name: "In a bot's colour", label: "Send", icon: <ArrowUp size={16} /> },
  { look: "danger", name: "Danger", label: "Hang up", icon: <X size={16} /> },
];
const nothing = () => undefined;
const percent = (value: number) => `${value}%`;

function Buttons({ allBusy }: { allBusy: boolean }) {
  return (
    <Group title="Buttons" columns={PRESS_COLUMNS}>
      {BUTTONS.map(({ look, name, words }) => (
        <StateLine key={look} name={name} columns={PRESS_COLUMNS}>
          {(column) => <Button look={look} disabled={column.off} busy={column.busy || allBusy}>{words}</Button>}
        </StateLine>
      ))}
      <Line name="Busy, with a word">
        <Button look="primary" busy busyLabel="Saving…">Save</Button>
        <Button busy busyLabel="Retrying…">Try again</Button>
        <Button look="danger" busy busyLabel="Deleting…">Delete</Button>
      </Line>
      <Line name="Sizes">
        <Button size="tight" busy={allBusy}>In a line of words</Button>
        <Button size="row" busy={allBusy}>In a row</Button>
        <Button size="lines" busy={allBusy}>In a notice</Button>
        <Button size="window" busy={allBusy}>In a window</Button>
        <Button size="card" busy={allBusy}>In a chat card</Button>
        <Button size="page" look="primary" icon={<Plus />} busy={allBusy}>The next step of a phone page</Button>
      </Line>
      <Line name="With a menu's arrow">
        <span className="flex"><Button size="card" look="primary" joinsMenu busy={allBusy}>Allow once</Button><MenuArrow label="More ways to allow" /></span>
        <Button size="card" look="primary" joinsMenu="later" busy={allBusy}>Allow once</Button>
      </Line>
      <Line name="In a pressed row"><Pressable look="row" className="flex w-full max-w-80 items-center justify-between p-2 text-label"><span>Japanese</span><ButtonMark>Download</ButtonMark></Pressable></Line>
      <Line name="On a link"><ButtonLink href="https://example.com" icon={<Search />}>Open the page</ButtonLink></Line>
      <Line name="With icon">
        <Button size="row" icon={<Plus />} busy={allBusy}>New bot</Button>
        <Button size="row" opensOutside busy={allBusy}>Book flight</Button>
        <Button look="primary" icon={<Plus />} busy={allBusy}>New bot</Button>
        <Button size="card" look="danger" icon={<Trash2 />} busy={allBusy} busyLabel="Deleting…">Delete Pepper</Button>
      </Line>
      <Line name="That copies">
        <CopyButton size="row" look="quiet" text="tako setup" busy={allBusy}>Copy</CopyButton>
        <CopyButton text="https://example.com" busy={allBusy}>Copy link</CopyButton>
        <CopyIconButton size="row" text="tako setup" label="Copy the command" />
      </Line>
    </Group>
  );
}

function IconButtons({ allBusy }: { allBusy: boolean }) {
  return (
    <Group title="Icon buttons" columns={PRESS_COLUMNS}>
      {ICON_BUTTONS.map(({ look, name, label, icon }) => (
        <StateLine key={look} name={name} columns={PRESS_COLUMNS}>
          {(column) => <IconButton look={look} label={label} style={look === "bot" ? botButtonStyle("blue") : undefined} disabled={column.off} busy={column.busy || allBusy}>{icon}</IconButton>}
        </StateLine>
      ))}
      <Line name="Sizes">
        <IconButton look="filled" size="tight" label="Close" busy={allBusy}><X size={14} /></IconButton>
        <IconButton look="filled" size="row" label="Close" busy={allBusy}><X size={14} /></IconButton>
        <IconButton look="filled" size="window" label="Close" busy={allBusy}><X size={16} /></IconButton>
        <IconButton look="filled" size="card" label="Close" busy={allBusy}><X size={16} /></IconButton>
        <IconButton look="filled" size="page" label="Close" busy={allBusy}><X size={18} /></IconButton>
        <IconButton look="filled" size="large" label="Close" busy={allBusy}><X size={18} /></IconButton>
      </Line>
      <Line name="On a link">
        <IconLink href="https://example.com" label="Save the picture"><Download size={16} /></IconLink>
        <IconLink href="https://example.com" look="floating" size="card" label="Save the picture"><Download size={16} /></IconLink>
      </Line>
      <Line name="In a strip">
        <IconButton square size="tight" label="Copy"><Copy size={14} /></IconButton>
        <IconButton square size="row" label="Settings"><Settings size={16} /></IconButton>
        <IconButton square size="row" label="Search" pressed><Search size={16} /></IconButton>
      </Line>
      <Line name="Side by side">
        <div className="flex">
          <IconButton square size="row" label="Move up"><ArrowUp size={14} /></IconButton>
          <IconButton square size="row" label="Move down"><ArrowDown size={14} /></IconButton>
          <IconButton square size="row" label="Remove"><Trash2 size={14} /></IconButton>
        </div>
        <div className="flex">
          <IconButton size="tight" label="Edit"><Settings size={14} /></IconButton>
          <IconButton size="tight" label="Forget"><Trash2 size={14} /></IconButton>
        </div>
        <div className="flex items-center">
          <TextButton>Try again</TextButton>
          <IconButton square size="row" label="Copy the error"><Copy size={14} /></IconButton>
          <Switch aria-label="Tool server" checked onCheckedChange={nothing} />
        </div>
      </Line>
      <Line name="Above each other" nameAtTop><RichTable {...TIMES} name="Trains" card /></Line>
      <div className="md:pl-[120px]"><RichTable {...LINKED_FILES} name="Files" card /></div>
    </Group>
  );
}

const TIMES = { columns: [{ text: "Train" }, { text: "Leaves" }], rows: [["Lisbon", "9:10"], ["Porto", "11:40"], ["Faro", "14:05"]].map((row) => row.map((text) => ({ text }))) };
const LINKED_FILES = { columns: [{ text: "What" }, { text: "Where" }], rows: [["Pictures", "the folder"], ["Text", "the report"], ["Notes", "the list"]].map(([what, where]) => [{ text: what! }, { text: where!, content: <Pressable className="text-accent underline">{where}</Pressable> }]) };

function TextButtons({ allBusy }: { allBusy: boolean }) {
  return (
    <Group title="Text buttons" columns={PRESS_COLUMNS}>
      <StateLine name="Quiet" columns={PRESS_COLUMNS}>
        {(column) => <TextButton className="-ms-1.5" disabled={column.off} busy={column.busy || allBusy}>Show all</TextButton>}
      </StateLine>
      <StateLine name="Link" columns={PRESS_COLUMNS}>
        {(column) => <TextButton look="accent" className="-ms-1.5" disabled={column.off} busy={column.busy || allBusy}>Learn more</TextButton>}
      </StateLine>
      <StateLine name="Danger" columns={PRESS_COLUMNS}>
        {(column) => <TextButton look="danger" className="-ms-1.5" disabled={column.off} busy={column.busy || allBusy}>Remove</TextButton>}
      </StateLine>
      <Line name="A link in a sentence"><p className="m-0 text-label text-ink-secondary">Make a key on <TextLink href="https://example.com">the service's page</TextLink> and paste it here.</p></Line>
      <Line name="A link alone"><TextLink look="accent" size="small" opensOutside href="https://example.com">Get a key</TextLink><TextLink look="accent" size="label" href="https://example.com">Show all trips</TextLink></Line>
    </Group>
  );
}

function PressedRows() {
  return (
    <Group title="Pressed rows" columns={PRESS_COLUMNS}>
      <StateLine name="Row" columns={PRESS_COLUMNS}>
        {(column) => (
          <Pressable look="row" disabled={column.off} className="-ms-2 flex min-h-8 items-center rounded-square px-2 text-label touch:min-h-11">
            <span className="min-w-0 flex-1 truncate">Backups</span>
          </Pressable>
        )}
      </StateLine>
    </Group>
  );
}

function SwitchCell({ column }: { column: Column }) {
  const [on, setOn] = useState(Boolean(column.chosen));
  return <Switch aria-label="Notifications" checked={on} onCheckedChange={setOn} disabled={column.off} />;
}

function CheckboxCell({ column }: { column: Column }) {
  const [on, setOn] = useState(Boolean(column.chosen));
  return <Checkbox aria-label="Every bot" checked={on} onCheckedChange={setOn} disabled={column.off} />;
}

function Choices() {
  const [pepper, setPepper] = useState(true);
  const [who, setWho] = useState("all");
  const [flight, setFlight] = useState("Morning");
  const [extras, setExtras] = useState(["Bag"]);
  return (
    <Group title="Choices" columns={CHOICE_COLUMNS}>
      <StateLine name="Switch" columns={CHOICE_COLUMNS}>{(column) => <SwitchCell column={column} />}</StateLine>
      <StateLine name="Checkbox" columns={CHOICE_COLUMNS}>{(column) => <CheckboxCell column={column} />}</StateLine>
      <StateLine name="Radio" columns={CHOICE_COLUMNS}>
        {(column) => (
          <RadioGroup label="Who can use it" value={column.chosen ? "all" : null} onValueChange={nothing} disabled={column.off} className="flex">
            <Radio value="all" aria-label="Every bot" />
          </RadioGroup>
        )}
      </StateLine>
      <Line name="With words" className="gap-x-6">
        <ChoiceLabel box={<Checkbox checked={pepper} onCheckedChange={setPepper} />}>Pepper</ChoiceLabel>
        <ChoiceLabel box={<Checkbox checked="some" onCheckedChange={nothing} />}>Some of them</ChoiceLabel>
        <ChoiceLabel box={<Checkbox checked={false} wrong onCheckedChange={nothing} />}>Still to choose</ChoiceLabel>
      </Line>
      <Line name="One of two">
        <RadioGroup label="Who can use it" value={who} onValueChange={setWho} className="flex flex-wrap gap-x-6 gap-y-3">
          <ChoiceLabel box={<Radio value="all" />}>Every bot</ChoiceLabel>
          <ChoiceLabel box={<Radio value="some" />}>Only some</ChoiceLabel>
        </RadioGroup>
      </Line>
      <Line name="A list of boxes" nameAtTop>
        <div className="flex w-60 flex-col gap-1.5 touch:gap-0">
          <RadioGroup label="Who may use it" value={who} onValueChange={setWho} className="flex flex-col gap-1.5 touch:gap-0">
            <ChoiceLabel box={<Radio value="all" />}>All bots</ChoiceLabel>
            <ChoiceLabel box={<Radio value="some" />}>Only these</ChoiceLabel>
          </RadioGroup>
          {["Bag", "Seat", "Meal"].map((extra) => (
            <ChoiceLabel key={extra} box={<Checkbox checked={extras.includes(extra)} onCheckedChange={(on) => setExtras(on ? [...extras, extra] : extras.filter((one) => one !== extra))} />}>{extra} for the trip</ChoiceLabel>
          ))}
        </div>
      </Line>
      <Line name="Whole rows">
        <RadioGroup label="Which flight" value={flight} onValueChange={setFlight} className="flex w-60 flex-col">
          {["Morning", "Evening"].map((time) => (
            <RadioRow key={time} value={time} className="flex min-h-8 items-center rounded-square px-2 text-label ready:hover:bg-fill data-checked:bg-fill touch:min-h-11">{time}</RadioRow>
          ))}
        </RadioGroup>
      </Line>
      <Line name="Rows to tick">
        <div role="group" aria-label="Extras" className="flex gap-1.5">
          {["Bag", "Seat", "Meal"].map((extra) => (
            <CheckboxRow key={extra} checked={extras.includes(extra)} onCheckedChange={(on) => setExtras(on ? [...extras, extra] : extras.filter((one) => one !== extra))}
              className="h-8 rounded-full bg-fill px-3 text-label data-checked:bg-primary data-checked:text-primary-ink touch:h-11">{extra}</CheckboxRow>
          ))}
        </div>
        <span className="flex items-center gap-2"><RadioMark chosen /><RadioMark chosen={false} /><RadioMark chosen={false} wrong /><CheckboxMark checked /><CheckboxMark checked={false} /></span>
      </Line>
    </Group>
  );
}

function Strips() {
  const [look, setLook] = useState("auto");
  const [size, setSize] = useState("m");
  const [tab, setTab] = useState("files");
  return (
    <Group title="Segments and tabs">
      <Line name="Segments">
        <SegmentedControl label="Appearance" value={look} onValueChange={setLook} options={[{ value: "auto", label: "Auto" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
      </Line>
      <Line name="Equal">
        <SegmentedControl width="equal" className="w-full max-w-72" label="Text size" value={size} onValueChange={setSize} options={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />
      </Line>
      <Line name="Off">
        <SegmentedControl disabled label="Send with" value="enter" onValueChange={nothing} options={[{ value: "enter", label: "Enter" }, { value: "shift", label: "Shift+Enter" }]} />
      </Line>
      <Line name="Tabs" nameAtTop>
        <Tabs value={tab} onValueChange={setTab} className="flex min-w-0 flex-col gap-2">
          <TabList label="Beside the chat" tabs={[{ value: "files", label: "Files", count: 12 }, { value: "computer", label: "Computer" }, { value: "designs", label: "Designs" }]} />
          <TabPanel value="files" className="px-2 text-label text-ink-secondary">12 files from this chat</TabPanel>
          <TabPanel value="computer" className="px-2 text-label text-ink-secondary">Pepper’s computer is asleep</TabPanel>
          <TabPanel value="designs" className="px-2 text-label text-ink-secondary">2 designs from this chat</TabPanel>
        </Tabs>
      </Line>
      <Line name="Without a look">
        <Tabs value={tab} onValueChange={setTab}>
          <BareTabList label="Open pages" className="flex gap-1">
            {["files", "computer", "designs"].map((page) => <BareTab key={page} value={page} className={cn("h-7 rounded-field px-2.5 text-label capitalize touch:h-11", page === tab ? "bg-fill text-ink" : "text-ink-secondary")}>{page}</BareTab>)}
          </BareTabList>
        </Tabs>
      </Line>
    </Group>
  );
}

function Fields() {
  const [name, setName] = useState("Pepper");
  const [find, setFind] = useState("");
  const [address, setAddress] = useState("pepper@");
  const [key, setKey] = useState("sk-example-0000");
  const [about, setAbout] = useState("Answers questions about orders and refunds, and hands over to a person when someone asks for one.");
  return (
    <Group title="Fields">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 md:grid-cols-3">
        <FieldCell caption="Empty"><TextField aria-label="Bot’s name" placeholder="Pepper" value="" onValueChange={nothing} /></FieldCell>
        <FieldCell caption="Filled in"><TextField aria-label="Bot’s name" value={name} onValueChange={setName} /></FieldCell>
        <FieldCell caption="Off"><TextField aria-label="Bot’s name" disabled value="Pepper" onValueChange={nothing} /></FieldCell>
        <FieldCell caption="With an icon and keys">
          <TextField aria-label="Search" placeholder="Search" value={find} onValueChange={setFind} start={<Search size={14} aria-hidden="true" />} end={<Kbd keys="Ctrl K" />} />
        </FieldCell>
        <FieldCell caption="Wrong value">
          <TextField aria-label="Email" aria-describedby="email-wrong" wrong value={address} onValueChange={setAddress} />
          <span id="email-wrong" className="text-small text-danger">Add the part after the @</span>
        </FieldCell>
        <FieldCell caption="Secret"><PasswordField aria-label="Key" showLabel="Show key" autoComplete="off" value={key} onValueChange={setKey} /></FieldCell>
        <FieldCell caption="In a row"><TextField size="row" aria-label="Bot’s name" value={name} onValueChange={setName} /></FieldCell>
        <FieldCell caption="In a chat card"><TextField size="card" aria-label="Bot’s name" value={name} onValueChange={setName} /></FieldCell>
        <FieldCell caption="Without a box"><BareField aria-label="Bot’s name" value={name} onValueChange={setName} className="h-8 text-title font-medium touch:h-11" /></FieldCell>
        <FieldCell caption="Several lines, without a box"><BareTextArea rows={1} aria-label="What it does" value={about} onValueChange={setAbout} className="text-body" /></FieldCell>
        <FieldCell caption="Several lines"><TextArea grows rows={2} aria-label="What it does" value={about} onValueChange={setAbout} /></FieldCell>
      </div>
    </Group>
  );
}

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name) => ({ value: name, letter: name[0]!, name }));
const ROOMS = ["Window", "Terrace", "Bar"].map((room) => ({ value: room, label: room }));

function CardFields() {
  const [room, setRoom] = useState("Terrace");
  const [date, setDate] = useState("2026-10-14");
  const [time, setTime] = useState("19:30");
  const [guests, setGuests] = useState(2);
  const [days, setDays] = useState(["Monday", "Thursday"]);
  const [length, setLength] = useState("30");
  return (
    <Group title="In a chat card">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 md:grid-cols-3">
        <FieldCell caption="Choice"><Dropdown look="card" label="Table" value={room} options={ROOMS} onValueChange={setRoom} onClear={() => setRoom("")} placeholder="Choose" /></FieldCell>
        <FieldCell caption="Choice, empty"><Dropdown look="card" label="Table, empty" value="" options={ROOMS} onValueChange={nothing} placeholder="Choose" /></FieldCell>
        <FieldCell caption="Choice, wrong value"><Dropdown look="card" label="Table, missing" aria-invalid value="" options={ROOMS} onValueChange={nothing} placeholder="Choose" /></FieldCell>
        <FieldCell caption="Date"><DateField label="Date in a card" value={date} onValueChange={setDate} onClear={() => setDate("")} /></FieldCell>
        <FieldCell caption="Date, empty"><DateField label="Date, empty" value="" onValueChange={nothing} placeholder="Any day" /></FieldCell>
        <FieldCell caption="Date, off"><DateField label="Date, off" disabled value="2026-10-14" onValueChange={nothing} /></FieldCell>
        <FieldCell caption="Time"><TimePicker label="Time in a card" value={time} onValueChange={setTime} onClear={() => setTime("")} /></FieldCell>
        <FieldCell caption="Time, empty"><TimePicker label="Time, empty" value="" onValueChange={nothing} /></FieldCell>
        <FieldCell caption="Time, off"><TimePicker label="Time, off" disabled value="19:30" onValueChange={nothing} /></FieldCell>
        <FieldCell caption="Number"><div className="flex flex-wrap gap-3"><NumberField label="Guests" value={guests} onValueChange={setGuests} min={1} max={8} /><NumberField label="Guests, off" disabled value={2} onValueChange={nothing} /></div></FieldCell>
        <FieldCell caption="Days"><WeekdayPicker aria-label="Repeat on" days={WEEK} picked={days} onPick={setDays} /></FieldCell>
        <FieldCell caption="One of a few">
          <RadioGroup label="Length" value={length} onValueChange={setLength} className="flex flex-wrap gap-x-[18px] gap-y-2">
            {["15", "30", "60"].map((minutes) => <ChoiceLabel key={minutes} size="card" box={<Radio value={minutes} />}>{minutes} min</ChoiceLabel>)}
          </RadioGroup>
        </FieldCell>
      </div>
    </Group>
  );
}

const Wave = ({ played }: { played: number }) => (
  <span aria-hidden="true" className="flex h-8 w-full items-center justify-between">
    {Array.from({ length: 32 }, (_, bar) => <span key={bar} className={cn("w-0.5 rounded-full", bar * 100 < played * 32 ? "bg-ink" : "bg-ink/25")} style={{ height: `${30 + 70 * Math.abs(Math.sin(bar))}%` }} />)}
  </span>
);

function Amounts() {
  const [volume, setVolume] = useState(60);
  const [effort, setEffort] = useState(2);
  return (
    <Group title="Amounts">
      <Line name="Slider"><Slider className="w-full max-w-80" label="Volume" value={volume} onValueChange={setVolume} valueText={percent} /></Line>
      <Line name="With stops"><Slider className="w-full max-w-80" label="Effort" min={0} max={4} dots={[0, 1, 2, 3, 4]} value={effort} onValueChange={setEffort} valueText={(at) => ["Lowest", "Low", "Medium", "High", "Highest"][at]!} /></Line>
      <Line name="Off"><Slider disabled className="w-full max-w-80" label="Effort" min={0} max={4} dots={[0, 1, 2, 3, 4]} value={2} onValueChange={nothing} valueText={String} /></Line>
      <Line name="Without a look"><BareSlider className="w-full max-w-80" label="Place in the recording" max={100} step={1} value={volume} onValueChange={setVolume} valueText={percent}><Wave played={volume} /></BareSlider></Line>
      <Line name="Progress"><Progress className="w-full max-w-80" size="list" label="Uploading notes.pdf" value={40} /></Line>
      <Line name="Unknown"><Progress className="w-full max-w-80" size="list" label="Getting ready" value="unknown" /></Line>
      <Line name="Used up" className="max-w-80 flex-col items-stretch gap-2.5">
        <Meter label="Today" value={35} />
        <Meter label="This week" value={82} tone="warning" />
        <Meter label="This month" value={100} tone="danger" />
      </Line>
    </Group>
  );
}

function Marks() {
  return (
    <Group title="Marks">
      <Line name="Badges">
        <Badge>Draft</Badge><Badge tone="accent">New</Badge><Badge tone="success">Connected</Badge><Badge tone="warning">Runs out soon</Badge><Badge tone="danger">Failed</Badge>
      </Line>
      <Line name="Dots" className="gap-x-5 text-label">
        <span className="inline-flex items-center gap-2"><StatusDot tone="success" />Online</span>
        <span className="inline-flex items-center gap-2"><StatusDot tone="warning" />Waiting</span>
        <span className="inline-flex items-center gap-2"><StatusDot tone="danger" />Failed</span>
        <span className="inline-flex items-center gap-2"><StatusDot tone="off" />Asleep</span>
      </Line>
      <Line name="Spinners" className="text-ink-secondary"><Spinner size="note" /><Spinner size="text" /><Spinner size="icon" /><Spinner size="page" label="Loading" /></Line>
      <Line name="Keys"><Kbd keys="Ctrl K" /><Kbd keys="Enter" /><Kbd keys="Esc" /></Line>
      <Line name="Line"><Separator className="max-w-80" /></Line>
    </Group>
  );
}

const noop = () => {};
const BOT_ROWS = menuGroups([
  [{ key: "new", label: "New chat", icon: <Plus size={16} />, onSelect: noop }, { key: "copy", label: "Copy link", icon: <Copy size={16} />, end: "Ctrl L", onSelect: noop }],
  [
    { key: "move", label: "Move to section", icon: <Settings size={16} />, submenu: [{ key: "work", label: "Work", checked: true, onSelect: noop }, { key: "home", label: "Home", checked: false, onSelect: noop }, { key: "none", label: "No section", checked: false, onSelect: noop }] },
    { key: "find", label: "Search its chats", note: "Also reads its files", icon: <Search size={16} />, onSelect: noop },
    { key: "off", label: "Not possible now", icon: <X size={16} />, disabled: true, onSelect: noop },
  ],
  [{ key: "delete", label: "Delete", icon: <Trash2 size={16} />, danger: true, onSelect: noop }],
]);
const SORT_ROWS = menuGroups([
  [{ key: "name", label: "Name", heading: "Sort by", checked: true, onSelect: noop }, { key: "age", label: "Last used", checked: false, onSelect: noop }],
  [{ key: "small", label: "Small", heading: "Size", checked: false, onSelect: noop }, { key: "large", label: "Large", checked: true, onSelect: noop }],
]);
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ value: day, label: day }));
const MODELS: DropdownOption[] = [
  { value: "quick", label: "Quick", note: "Free", hint: "Answers at once", startsGroup: { label: "Recommended", end: "Cost" } },
  { value: "deep", label: "Deep", note: "High", hint: "Thinks before it answers" },
  { value: "steady", label: "Steady", startsGroup: { label: "Others" } },
  { value: "away", label: "Away", disabled: true },
];
const VOICES = ["Amber", "Birch", "Cedar", "Dune", "Ember", "Fern", "Grove", "Hazel"].map((voice) => ({ value: voice, label: voice, preview: <span className="size-4 rounded-full bg-accent" /> }));

function Picks() {
  const [day, setDay] = useState("Monday");
  const [model, setModel] = useState("quick");
  const [voice, setVoice] = useState("Cedar");
  return (
    <Line name="Dropdowns">
      <Dropdown label="Day" value={day} options={DAYS} onValueChange={setDay} />
      <Dropdown label="Thinking" value={model} options={MODELS} onValueChange={setModel} />
      <Dropdown label="Voice" value={voice} options={VOICES} onValueChange={setVoice} />
      <Dropdown label="Nothing yet" value="" placeholder="Choose…" options={DAYS} onValueChange={noop} />
      <Dropdown label="Off" value="Monday" options={DAYS} disabled onValueChange={noop} />
      <span className="w-60"><Dropdown look="field" label="Day in a form" value={day} options={DAYS} onValueChange={setDay} /></span>
    </Line>
  );
}

function Card() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={anchor} aria-expanded={open} onClick={() => setOpen(!open)}>Card</Button>
      <Popover open={open} anchor={anchor} align="start" label="About this file" initialFocus="content" className="w-72 gap-3 p-4"
        onClose={(refocus) => { setOpen(false); if (refocus) anchor.current?.focus(); }}>
        <p className="m-0 text-label">Anything can stand in a card. It closes on Escape and on a press outside.</p>
        <Button className="self-end" onClick={() => setOpen(false)}>Done</Button>
      </Popover>
    </>
  );
}

const TRAINS = [{ id: "coast", name: "Coast line" }, { id: "coast/lisbon", name: "Lisbon", within: "coast" }, { id: "coast/porto", name: "Porto", within: "coast" }, { id: "night", name: "Night train" }];

function Folding() {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("coast/porto");
  const [opened, setOpened] = useState<string[]>([]);
  const anchor = useRef<HTMLButtonElement>(null);
  const shown = TRAINS.filter(({ within }) => !within || opened.includes(within));
  const fold = (id: string, opens: boolean) => setOpened(opens ? [id] : []);
  const close = (refocus = true) => { setOpen(false); if (refocus) anchor.current?.focus(); };
  return (
    <>
      <PickerPill ref={anchor} value={TRAINS.find(({ id }) => id === picked)!.name} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} />
      <Popover open={open} anchor={anchor} align="start" label="Train" initialFocus="[tabindex='0']" className="w-60" onClose={close}>
        <FoldingList label="Train" rows={shown.map(({ id, within }) => ({ id, within, opens: id === "coast" }))} chosen={picked} open={opened} landsOn={null} onFold={fold}
          onPress={(id) => { if (id === "coast") fold(id, !opened.includes(id)); else { setPicked(id); close(); } }} className="flex flex-col px-3.5 py-1.5 text-label">
          {shown.map(({ id, name, within }) => <FoldingRow key={id} id={id} className={cn("flex h-9 items-center", within && "ps-4")}>{name}</FoldingRow>)}
        </FoldingList>
      </Popover>
    </>
  );
}

function Popups() {
  return (
    <Group title="Menus and cards">
      <Line name="Menus">
        <Menu label="Bot" rows={BOT_ROWS} align="start"><MenuTrigger render={<Button>Bot menu</Button>} /></Menu>
        <Menu label="Sorting" rows={SORT_ROWS} align="start" dense><MenuTrigger render={<Button>Sorting, dense</Button>} /></Menu>
        <Menu label="Held" rows={BOT_ROWS} align="start"><MenuContextTrigger render={<Button>Right click or hold</Button>} /></Menu>
        <Card />
        <Folding />
      </Line>
      <Picks />
      <Finding />
        <WalkingThroughFolders />
      <Line name="Messages">
        <Button onClick={() => say("Copied the link")}>Say it</Button>
        <Button onClick={() => sayWithUndo({ kind: "deleted", text: "Deleted the chat", failedText: "Couldn’t bring it back", undo: () => Promise.resolve() })}>With Undo</Button>
        <Button onClick={() => say("Couldn’t save the name. Try again.", { tone: "error" })}>Say it failed</Button>
      </Line>
      <Line name="Hover text"><Button title="Shown after a short rest">Rest on me</Button><Button title="The words glide from one to the next">Then on me</Button></Line>
    </Group>
  );
}

const FOUND = [{ name: "Pepper", detail: "Answered the refund for order 1042" }, { name: "Opening hours in July", detail: "A chat from Monday" }, { name: "Settings", detail: "General" }];

function Finding() {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const rows = FOUND.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()));
  const marked = (rows.find(({ name }) => name === picked) ?? rows[0])?.name ?? null;
  return (
    <Line name="Search list" nameAtTop>
      <div className="flex h-60 w-full max-w-96 flex-col rounded-card bg-menu">
        <SearchList query={query} onQueryChange={setQuery} marked={marked} onMark={setPicked} onPick={noop} onEscape={() => setQuery("")}>
          <div className="p-4 pb-2"><SearchListField label="Search everything" className="w-full text-body" /></div>
          <SearchListRows label="Found">
            {rows.map(({ name, detail }) => <SearchListRow key={name} value={name} leading={<Search size={14} />} title={name} detail={detail} kind="Example" />)}
          </SearchListRows>
        </SearchList>
      </div>
    </Line>
  );
}

const WALKED = ["apps", "docs", "scripts"];

function WalkingThroughFolders() {
  const [query, setQuery] = useState("");
  const [marked, setMarked] = useState<string | null>("this");
  const step = (name: string) => ({ name, label: `${name}, back`, onLeave: noop });
  return (
    <Line name="Search list with levels" nameAtTop>
      <div className="flex h-72 w-full max-w-xl flex-col rounded-card bg-menu">
        <SearchList query={query} onQueryChange={setQuery} marked={marked} onMark={setMarked} onPick={noop} onEscape={() => setQuery("")}>
          <SearchListBar label="Search folders" steps={["Laptop", "Home", "garden"].map(step)} />
          <SearchListGroups label="Folders in garden">
            <SearchListGroup label="Add"><SearchListDenseRow value="this" icon={<Search size={12} />} title="Add this folder" where={{ short: "~/garden", whole: "/home/sample/garden" }} /></SearchListGroup>
            <SearchListGroup label="Folders" count={WALKED.length}>{WALKED.map((name) => <SearchListDenseRow key={name} value={name} icon={<Search size={12} />} title={name} opens />)}</SearchListGroup>
          </SearchListGroups>
          <SearchListKeys enter="Add" escape="Back" />
        </SearchList>
      </div>
    </Line>
  );
}

function Notices({ allBusy }: { allBusy: boolean }) {
  const retry = { label: "Try again", busy: allBusy }, other = { label: "Not now" };
  return (
    <Group title="Notices">
      <div className="grid grid-cols-1 gap-x-12 gap-y-3 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          <Notice tone="danger" title="Pepper couldn’t answer" details="Error 529: the service is overloaded" actions={[retry, other]} onDismiss={nothing}>The service is busy. Try again in a minute.</Notice>
          <Notice icon="key" title="Sign in again" actions={[{ label: "Sign in" }]}>Your sign-in has ended.</Notice>
          <Notice tone="reached" icon="gauge" title="Pepper hit its limit" actions={[{ label: "Continue at 3:52 PM when your weekly limit resets", busy: allBusy }]} />
          <Notice title="Reading the file" isWorking>This can take a minute.</Notice>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Notice>Replies wait until your computer is back.</Notice>
          <Notice icon="gauge" actions={[{ label: "See usage" }]} onDismiss={nothing}>90% of this week is used up.</Notice>
          <Notice tone="reached" icon="gauge" actions={[{ label: "Saver mode", busy: allBusy }]}>Weekly limit reached</Notice>
          <Notice tone="danger" title="The server did not answer" onDismiss={nothing} />
          <Notice tone="danger" actions={[retry, other]} onDismiss={nothing}>Couldn’t load the notes.</Notice>
          <Notice isWorking actions={[{ label: "Stop" }]}>Waiting for the notes of the call…</Notice>
        </div>
      </div>
    </Group>
  );
}

function Windows() {
  const [shown, setShown] = useState<"form" | "list" | "page" | "question" | null>(null);
  const [name, setName] = useState("Office");
  const [day, setDay] = useState("Monday");
  const close = () => setShown(null);
  return (
    <Group title="Windows">
      <Line name="Open one">
        <Button onClick={() => setShown("form")}>A form</Button>
        <Button onClick={() => setShown("list")}>A list</Button>
        <Button onClick={() => setShown("page")}>A page</Button>
        <Button onClick={() => setShown("question")}>A question</Button>
      </Line>
      <AnimatePresence>
        {shown === "form" && (
          <FormDialog key="form" title="Edit place" description="Bots in this place share its files." onSave={close} onClose={close}>
            <TextField autoFocus aria-label="Name" value={name} onValueChange={setName} />
            <Dropdown look="field" label="Quiet day" value={day} options={DAYS} onValueChange={setDay} />
          </FormDialog>
        )}
        {shown === "list" && (
          <Dialog key="list" size="list" title="Archived chats" onClose={close}>
            {["Refund for order 1042", "Opening hours in July", "New price list"].map((chat) => <div key={chat} className="flex h-11 items-center justify-between px-2.5 text-label">{chat}<Button size="row">Bring back</Button></div>)}
          </Dialog>
        )}
        {shown === "page" && (
          <Dialog key="page" size="page" title="What changed in Tako" onClose={close} footer={<Button look="primary" onClick={close}>Done</Button>}>
            <p className="m-0 px-2.5 text-body">Pepper can plan a trip from start to end now, and asks before it books.</p>
          </Dialog>
        )}
      </AnimatePresence>
      <ConfirmDialog open={shown === "question"} title="Delete Office?" body="Its 3 bots stop, and their files are gone for good." confirmLabel="Delete Office" onCancel={close} onConfirm={close} />
    </Group>
  );
}

const TEXT = [
  ["text-heading", "Heading", "22"], ["text-title", "Title", "17"], ["text-lead", "Lead", "15"], ["text-body", "Body", "14"],
  ["text-label", "Label", "13"], ["text-small", "Small", "12"], ["text-note", "Note", "11"],
] as const;
const FILLS = [["bg-quiet", "Quiet"], ["bg-fill", "Fill"], ["bg-field", "Field"], ["bg-fill-hover", "Hover"], ["bg-fill-pressed", "Pressed"], ["bg-primary", "Primary"], ["bg-accent-border", "Accent"], ["bg-danger-fill", "Danger"]] as const;
const CORNERS = [["rounded-square", "Square"], ["rounded-field", "Field"], ["rounded-menu", "Menu"], ["rounded-window", "Window"], ["rounded-card", "Card"], ["rounded-tile", "Tile"], ["rounded-open-card", "Open"], ["rounded-full", "Button"]] as const;

function Tokens() {
  return (
    <Group title="Sizes and colours">
      <Line name="Text" className="items-baseline gap-x-6">
        {TEXT.map(([size, name, px]) => <span key={size} className={cn(size, "whitespace-nowrap")}>{name} <span className="text-ink-tertiary">{px}</span></span>)}
      </Line>
      <Line name="Fills" className="gap-x-4">
        {FILLS.map(([fill, name]) => <span key={fill} className="flex w-16 flex-col items-start gap-1.5 text-small text-ink-tertiary"><span className={cn(fill, "h-9 w-16 rounded-field")} />{name}</span>)}
      </Line>
      <Line name="Corners" className="gap-x-4">
        {CORNERS.map(([corner, name]) => <span key={corner} className="flex w-16 flex-col items-start gap-1.5 text-small text-ink-tertiary"><span className={cn(corner, "h-12 w-16 bg-fill")} />{name}</span>)}
      </Line>
    </Group>
  );
}

function Page() {
  const [allBusy, setAllBusy] = useState(false);
  useEffect(() => {
    Object.assign(window, { __showAllBusy: (busy: boolean) => flushSync(() => setAllBusy(busy)) });
  }, []);
  return (
    <main className="h-dvh overflow-y-auto bg-app text-ink">
      <div data-sheet="" className="mx-auto flex max-w-[1400px] flex-col gap-10 px-5 py-10 md:px-10">
        <h1 className="text-heading font-medium">Tako’s controls</h1>
        <div className="grid grid-cols-1 gap-x-12 gap-y-12 xl:grid-cols-[55fr_45fr]">
          <div className="flex min-w-0 flex-col gap-12"><Buttons allBusy={allBusy} /><IconButtons allBusy={allBusy} /><TextButtons allBusy={allBusy} /><PressedRows /><Marks /></div>
          <div className="flex min-w-0 flex-col gap-12"><Choices /><Strips /><Fields /><CardFields /><Amounts /></div>
        </div>
        <PicturesAndIcons />
        <RowsAndCards />
        <Pages />
        <EmptyAndFailed />
        <HelpersOfAPage />
        <Notices allBusy={allBusy} />
        <Popups />
        <Windows />
        <Tokens />
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<><Page /><TitleTooltips /><Toasts /></>);
